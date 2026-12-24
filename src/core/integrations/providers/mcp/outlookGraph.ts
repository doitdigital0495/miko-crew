import {
  OUTLOOK_ATTACHMENT_MAX_BYTES,
  OUTLOOK_BODY_MAX_CHARS,
  OUTLOOK_LIST_LIMIT_MAX,
  OUTLOOK_THREAD_BODY_MAX_CHARS,
  outlookMailboxRefusal,
  outlookSpecOf,
  outlookUnavailable,
} from "@shared/outlook";
import { cutText } from "@shared/textCut";
import { IntegrationOutcomeUnknown } from "../../binding";
import {
  Graph,
  OutlookGraphError,
  type OutlookGraphOptions,
  OutlookInvalidInputError,
} from "./outlookGraphClient";
import {
  ADDRESS_MAX_CHARS,
  asList,
  asRecord,
  attachmentSummary,
  eventSummary,
  formatRecipient,
  formatRecipients,
  listed,
  messageBody,
  messageReferences,
  messageSummary,
  safeIso,
  safeSubject,
  safeWebLink,
  str,
} from "./outlookGraphRecords";

export {
  assertNotASendingRoute,
  OutlookGraphError,
  type OutlookGraphFetchOptions,
  type OutlookGraphOptions,
  OutlookInvalidInputError,
  OutlookUnauthorizedError,
  verifyOutlookMailboxAccess,
} from "./outlookGraphClient";
export { sanitizeOutlookBody } from "./outlookGraphRecords";

/**
 * Trusted Microsoft Graph v1.0 client for the local Outlook connector
 * (docs/integrations.md, "Outlook"). One fixed route per action, under
 * `/v1.0/me` or, for a shared mailbox on the row's list, `/v1.0/users/{mailbox}`.
 * No route sends mail: replies and forwards are only ever created as drafts,
 * a move never lands in Deleted Items or Recoverable Items, a delete and a
 * discarded draft move to Deleted Items, and a rule never forwards, redirects
 * or deletes.
 *
 * Every fetch uses `redirect: "error"`, `credentials: "omit"`, strict input
 * validation, and bounded response reading. Access tokens are never returned
 * or included in errors.
 */

/** A conversation carries up to 25 message texts, each cut only once it arrived. */
const GRAPH_MAX_THREAD_BYTES = 8 * 1024 * 1024;
const EVENT_ATTENDEES_MAX = 100;

const LIST_SELECT =
  "id,subject,from,toRecipients,receivedDateTime,sentDateTime,isRead,isDraft,bodyPreview,hasAttachments,parentFolderId,flag,categories,conversationId,internetMessageId,webLink,replyTo";
const FOLDER_SELECT =
  "id,displayName,parentFolderId,childFolderCount,unreadItemCount,totalItemCount";
const ATTACHMENT_SELECT = "id,name,contentType,size,isInline";
const MAX_FOLDER_DEPTH = 300;
/** Outlook's own folders, by Graph's well-known names, which are never renamed. */
const OWN_FOLDERS = [
  "inbox",
  "drafts",
  "sentitems",
  "deleteditems",
  "archive",
  "junkemail",
  "outbox",
  "clutter",
  "conversationhistory",
  "syncissues",
] as const;

/** Names refused before any request: Deleted Items and Recoverable Items cannot hold a move or a new folder. */
function isForbiddenFolderName(ref: string): boolean {
  const lower = ref.toLowerCase();
  return lower === "deleteditems" || lower.startsWith("recoverableitems");
}

/** Rule actions that would send, copy or remove mail, which the connector never builds. */
const FORBIDDEN_RULE_ACTIONS = [
  "forwardTo",
  "forwardAsAttachmentTo",
  "redirectTo",
  "copyToFolder",
  "delete",
  "permanentDelete",
] as const;

/** Refuse a rule payload carrying an action that forwards, redirects or removes mail. */
export function assertRuleActionsSafe(actions: Record<string, unknown>): void {
  for (const key of FORBIDDEN_RULE_ACTIONS) {
    if (Object.hasOwn(actions, key)) {
      throw new OutlookGraphError(
        "An Outlook rule here never forwards, redirects or deletes mail.",
      );
    }
  }
}

/** The mailbox settings `read_mailbox_settings` answered whole, one part per action, under its same keys. */
const SETTINGS_PARTS: Record<string, (json: Record<string, unknown>) => Record<string, unknown>> = {
  read_auto_reply: (json) => {
    const auto = asRecord(json.automaticRepliesSetting);
    return {
      automaticReplies: {
        status: str(auto.status),
        externalAudience: str(auto.externalAudience),
        scheduledStart: safeIso(asRecord(auto.scheduledStartDateTime).dateTime),
        scheduledEnd: safeIso(asRecord(auto.scheduledEndDateTime).dateTime),
        internalMessage: cutText(str(auto.internalReplyMessage), 2000),
        externalMessage: cutText(str(auto.externalReplyMessage), 2000),
      },
    };
  },
  read_working_hours: (json) => {
    const hours = asRecord(json.workingHours);
    return {
      workingHours: {
        daysOfWeek: Array.isArray(hours.daysOfWeek) ? hours.daysOfWeek : [],
        startTime: str(hours.startTime),
        endTime: str(hours.endTime),
        timeZone: str(asRecord(hours.timeZone).name),
      },
    };
  },
  read_language_and_time_zone: (json) => ({
    timeZone: str(json.timeZone),
    language: str(asRecord(json.language).locale),
    dateFormat: str(json.dateFormat),
    timeFormat: str(json.timeFormat),
  }),
};

function recipientsPayload(addresses: readonly string[]): unknown[] {
  return addresses.map((address) => ({ emailAddress: { address } }));
}

/**
 * The MAPI properties behind In-Reply-To and References. Graph refuses both
 * names in `internetMessageHeaders`, which takes only `x-` headers.
 */
// i18n-exempt: a Graph property id
const IN_REPLY_TO_PROPERTY = "String 0x1042";
// i18n-exempt: a Graph property id
const REFERENCES_PROPERTY = "String 0x1039";

/** The chain a reply names: the earlier messages, then the one it answers, last and once. */
function referencesFor(inReplyTo: string, earlier: readonly string[] = []): string[] {
  return [...earlier.filter((id) => id !== inReplyTo), inReplyTo];
}

/** One header's value in a message's source, unfolded; empty when the message has none. */
function sourceHeader(source: string, name: string): string {
  const head = (source.split(/\r?\n\r?\n/, 1)[0] as string).replace(/\r?\n(?=[ \t])/g, "");
  const prefix = `${name.toLowerCase()}:`;
  const line = head.split(/\r?\n/).find((each) => each.toLowerCase().startsWith(prefix));
  return line?.slice(prefix.length).trim() ?? "";
}

type ReplyHeaders = "kept" | "dropped" | "unchecked";

/**
 * Whether the saved draft's own source names what it answers. Microsoft
 * documents the two properties but not that a draft keeps them, and its
 * answer to the save leaves them out. Every failure answers `unchecked`: the
 * draft exists by now, so an error here, a 401 above all, would have the
 * caller save it twice.
 */
async function replyHeadersOf(
  graph: Graph,
  draftPath: string,
  references: readonly string[],
): Promise<ReplyHeaders> {
  try {
    const source = await graph.bytes(
      {
        method: "GET",
        path: `${draftPath}/$value`,
        write: false,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "read the Outlook draft back",
      },
      graph.timeoutMs,
    );
    const text = source.toString("latin1");
    // i18n-exempt: a mail header's name
    const named = sourceHeader(text, "References").split(/\s+/);
    return sourceHeader(text, "In-Reply-To") === references.at(-1) &&
      references.every((id) => named.includes(id))
      ? "kept"
      : "dropped";
  } catch {
    return "unchecked";
  }
}

const REPLY_HEADERS_NOTES: Record<Exclude<ReplyHeaders, "kept">, string> = {
  // i18n-exempt: words served to the agent, never shown to a person
  dropped:
    "The draft is saved, but Outlook did not keep its link to the original message: it would go out as a loose new mail. Tell the person; saving it again makes a second draft.",
  // i18n-exempt: words served to the agent, never shown to a person
  unchecked:
    "The draft is saved, but whether Outlook kept its link to the original message could not be read back. Saving it again makes a second draft.",
};

function draftAnswer(
  record: Record<string, unknown>,
  fallbackSubject = "",
  replyHeaders?: ReplyHeaders,
): string {
  const id = str(record.id);
  if (!id) {
    // i18n-exempt: error message served to the crew, which stays English
    throw new IntegrationOutcomeUnknown(
      "Microsoft Graph did not return a draft ID. Check Drafts before trying again.",
    );
  }
  const webLink = safeWebLink(record.webLink);
  return JSON.stringify({
    id,
    subject: safeSubject(record.subject) || fallbackSubject,
    isDraft: true,
    to: formatRecipients(record.toRecipients),
    cc: formatRecipients(record.ccRecipients),
    ...(webLink ? { webLink } : {}),
    ...(replyHeaders ? { replyHeaders } : {}),
    ...(replyHeaders && replyHeaders !== "kept" ? { note: REPLY_HEADERS_NOTES[replyHeaders] } : {}),
  });
}

/** An ISO date or date and time as UTC, reading one with no offset as UTC rather than local time. */
function utcOf(value: string): string {
  const hasOffset = /(?:Z|[+-]\d{2}:\d{2})$/.test(value);
  const text = value.includes("T") ? value : `${value}T00:00:00`;
  const date = new Date(hasOffset ? text : `${text}Z`);
  if (Number.isNaN(date.getTime())) {
    throw new OutlookInvalidInputError(`Not a date and time: ${value}`);
  }
  return date.toISOString();
}

function odataString(text: string): string {
  return text.replace(/'/g, "''");
}

/**
 * Resolve a folder named by a well-known name or an id to the id Graph takes,
 * or refuse it. The folder must trace up through its parents to the top of
 * the mailbox's own folders (`msgfolderroot`) without passing Deleted Items:
 * that shuts out Deleted Items and everything under it, and every Recoverable
 * Items folder, which sits beside the top rather than under it. A folder
 * nested past the walk's limit or one the walk cannot trace is refused too.
 */
async function safeFolder(
  graph: Graph,
  base: string,
  ref: string,
  refusal: OutlookGraphError,
): Promise<string> {
  if (isForbiddenFolderName(ref)) throw refusal;
  const idOf = async (name: string): Promise<string> => {
    const found = await graph.send(
      {
        method: "GET",
        path: `${base}/mailFolders/${name}`,
        query: { $select: "id" },
        write: false,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "check the folder",
      },
      true,
    );
    return str(found.json.id);
  };
  const top = await idOf("msgfolderroot");
  const deleted = await idOf("deleteditems");
  if (!top || !deleted) {
    throw new OutlookGraphError(
      "Could not tell where this mailbox's folders start; nothing was changed.",
    );
  }
  let current = ref;
  let resolved = "";
  for (let depth = 0; depth <= MAX_FOLDER_DEPTH; depth++) {
    const folder = await graph.send(
      {
        method: "GET",
        path: `${base}/mailFolders/${encodeURIComponent(current)}`,
        query: { $select: "id,parentFolderId" },
        write: false,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "check the folder",
      },
      true,
    );
    if (folder.status === 404) {
      if (depth === 0) throw new OutlookGraphError("That Outlook folder was not found.");
      throw refusal;
    }
    const id = str(folder.json.id);
    if (!id || id === deleted) throw refusal;
    if (depth === 0) {
      if (id === top) throw refusal;
      resolved = id;
    } else if (id === top) {
      return resolved;
    }
    const parent = str(folder.json.parentFolderId);
    if (!parent) throw refusal;
    current = parent;
  }
  throw refusal;
}

// i18n-exempt: words served to the agent, never shown to a person
const moveRefusal = () =>
  new OutlookGraphError(
    "Mail is never moved to Deleted Items, Recoverable Items or a folder that cannot be traced to the top of the mailbox. Use delete_mail to delete.",
  );

/** Refuse one of Outlook's own folders, named or by its id, and answer the id of any other. */
async function ownedFolder(graph: Graph, base: string, ref: string): Promise<string> {
  // i18n-exempt: words served to the agent, never shown to a person
  const refusal = new OutlookGraphError(
    "Only a folder the person made is renamed, never one of Outlook's own or one in Deleted Items.",
  );
  if ((OWN_FOLDERS as readonly string[]).includes(ref.toLowerCase())) throw refusal;
  const id = await safeFolder(graph, base, ref, refusal);
  for (const name of OWN_FOLDERS) {
    const own = await graph.send(
      {
        method: "GET",
        path: `${base}/mailFolders/${name}`,
        query: { $select: "id" },
        write: false,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "check the folder",
      },
      true,
    );
    if (str(own.json.id) === id) throw refusal;
  }
  return id;
}

/** Refuse a message that is not a saved draft, before anything changes it. */
async function assertDraft(graph: Graph, path: string, refusal: string): Promise<void> {
  const { json } = await graph.send(
    {
      method: "GET",
      path,
      query: { $select: "id,isDraft" },
      write: false,
      // i18n-exempt: words served to the agent, never shown to a person
      what: "check the Outlook message is a draft",
    },
    true,
  );
  if (json.id === undefined) throw new OutlookGraphError("That Outlook message was not found.");
  if (json.isDraft !== true) throw new OutlookGraphError(refusal);
}

/** The conditions a rule input names, in Graph's own words; an empty list says to remove one. */
function ruleConditions(input: Record<string, unknown>): Record<string, unknown> {
  const from = input.from_addresses as string[] | undefined;
  return {
    ...(from ? { fromAddresses: recipientsPayload(from) } : {}),
    ...(input.subject_contains ? { subjectContains: input.subject_contains } : {}),
    ...(input.body_contains ? { bodyContains: input.body_contains } : {}),
  };
}

/** The actions a rule input names, in Graph's own words, its folder still as it was given. */
function ruleActions(input: Record<string, unknown>): Record<string, unknown> {
  return {
    ...(input.mark_as_read !== undefined ? { markAsRead: input.mark_as_read } : {}),
    ...(input.mark_importance !== undefined ? { markImportance: input.mark_importance } : {}),
    ...(input.assign_categories ? { assignCategories: input.assign_categories } : {}),
    ...(input.stop_processing_rules !== undefined
      ? { stopProcessingRules: input.stop_processing_rules }
      : {}),
    ...(input.move_to_folder !== undefined ? { moveToFolder: input.move_to_folder } : {}),
  };
}

/** Whether Graph's value for a rule part says anything: it returns the unset ones as null, false or empty. */
function holds(value: unknown): boolean {
  return Array.isArray(value)
    ? value.length > 0
    : value !== undefined && value !== null && value !== "" && value !== false;
}

const filled = (parts: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(parts).filter(([, value]) => holds(value)));

/** Refuse a rule that would match everything, or do nothing but stop later rules. */
function assertRuleWhole(
  conditions: Record<string, unknown>,
  actions: Record<string, unknown>,
): void {
  if (Object.keys(filled(conditions)).length === 0) {
    throw new OutlookInvalidInputError(
      "A rule needs at least one condition: from_addresses, subject_contains or body_contains.",
    );
  }
  if (Object.keys(filled(actions)).every((key) => key === "stopProcessingRules")) {
    throw new OutlookInvalidInputError(
      "A rule needs at least one action: move_to_folder, mark_as_read, mark_importance or assign_categories.",
    );
  }
}

/**
 * Execute one allowed Outlook Graph operation with a caller-supplied
 * in-memory access token. Refuses an action the sign-in did not grant and a
 * mailbox off the row's list before any request is made.
 */
export async function executeOutlookGraph(
  op: string,
  rawInput: unknown,
  accessToken: string,
  options: OutlookGraphOptions,
): Promise<string> {
  const spec = outlookSpecOf(op);
  if (!spec) throw new OutlookInvalidInputError(`Unsupported Outlook operation: ${String(op)}`);
  const parsed = spec.input.safeParse(rawInput ?? {});
  if (!parsed.success) {
    throw new OutlookInvalidInputError(
      `Invalid ${op} input: ${parsed.error.issues.map((issue) => issue.message).join("; ")}`,
    );
  }
  // biome-ignore lint/suspicious/noExplicitAny: the schema for `op` has checked each field read below
  const input = parsed.data as Record<string, any>;
  const unavailable = outlookUnavailable(spec, options.access);
  if (unavailable) throw new OutlookGraphError(unavailable);
  const mailbox = typeof input.mailbox === "string" ? input.mailbox : undefined;
  const refusal = outlookMailboxRefusal(spec, mailbox, options.access);
  if (refusal) throw new OutlookGraphError(refusal);

  const graph = new Graph(accessToken, options);
  const base = graph.base(mailbox);
  const messagePath = (id: string) => `${base}/messages/${encodeURIComponent(id)}`;
  const text = 'outlook.body-content-type="text"';

  switch (op) {
    case "list_mail":
    case "list_drafts": {
      const { limit, skip } = input;
      const folder = op === "list_drafts" ? "drafts" : (input.folder as string);
      // i18n-exempt: Microsoft Graph OData $orderby clause
      const orderBy = folder === "drafts" ? "lastModifiedDateTime desc" : "receivedDateTime desc";
      const { json } = await graph.send({
        method: "GET",
        path: `${base}/mailFolders/${encodeURIComponent(folder)}/messages`,
        query: {
          $top: String(limit),
          $select: LIST_SELECT,
          $skip: String(skip),
          $orderby: orderBy,
        },
        prefer: text,
        write: false,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "list Outlook mail",
      });
      const messages = listed(json, folder);
      return JSON.stringify({ folder, limit, skip, count: messages.length, messages });
    }

    case "search_mail": {
      const { query, limit } = input;
      const folder = input.folder as string | undefined;
      const { json } = await graph.send({
        method: "GET",
        path: folder
          ? `${base}/mailFolders/${encodeURIComponent(folder)}/messages`
          : `${base}/messages`,
        query: {
          $top: String(limit),
          $select: LIST_SELECT,
          $search: `"${String(query).replace(/["\\]/g, " ")}"`,
        },
        prefer: text,
        write: false,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "search Outlook mail",
      });
      const messages = listed(json, folder);
      return JSON.stringify({
        query,
        ...(folder ? { folder } : {}),
        limit,
        count: messages.length,
        messages,
      });
    }

    case "read_mail": {
      const select =
        "id,subject,from,toRecipients,ccRecipients,receivedDateTime,sentDateTime,isRead,isDraft,hasAttachments,body,bodyPreview,parentFolderId,conversationId,internetMessageId,webLink,replyTo";
      const { status, json: record } = await graph.send(
        {
          method: "GET",
          path: messagePath(input.message_id),
          query: { $select: select },
          prefer: text,
          write: false,
          // i18n-exempt: words served to the agent, never shown to a person
          what: "read the Outlook message",
        },
        true,
      );
      if (status === 404) throw new OutlookGraphError("That Outlook message was not found.");
      return JSON.stringify({
        id: str(record.id) || input.message_id,
        subject: safeSubject(record.subject),
        from: formatRecipient(record.from) ?? null,
        to: formatRecipients(record.toRecipients),
        cc: formatRecipients(record.ccRecipients),
        receivedAt: safeIso(record.receivedDateTime),
        sentAt: safeIso(record.sentDateTime),
        isRead: record.isRead === true,
        isDraft: record.isDraft === true,
        hasAttachments: record.hasAttachments === true,
        ...(str(record.parentFolderId) ? { folderId: str(record.parentFolderId) } : {}),
        ...messageReferences(record),
        ...messageBody(record, OUTLOOK_BODY_MAX_CHARS),
      });
    }

    case "read_thread": {
      const { conversation_id: conversation, limit } = input;
      const { json } = await graph.send({
        method: "GET",
        path: `${base}/messages`,
        query: {
          $top: String(limit),
          $select: `${LIST_SELECT},ccRecipients,body`,
          // Graph sorts a filtered list only by a property the filter names first.
          // i18n-exempt: Microsoft Graph OData $filter clause
          $filter: `receivedDateTime ge 1900-01-01T00:00:00Z and conversationId eq '${conversation}'`,
          // i18n-exempt: Microsoft Graph OData $orderby clause
          $orderby: "receivedDateTime desc",
        },
        prefer: text,
        write: false,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "read the Outlook conversation",
        maxBytes: GRAPH_MAX_THREAD_BYTES,
      });
      const messages = asList(json.value)
        .slice(0, OUTLOOK_LIST_LIMIT_MAX)
        .map((record) => {
          const { preview: _cut, ...summary } = messageSummary(record);
          return {
            ...summary,
            cc: formatRecipients(record.ccRecipients),
            ...messageReferences(record),
            ...messageBody(record, OUTLOOK_THREAD_BODY_MAX_CHARS),
          };
        });
      return JSON.stringify({
        conversationId: conversation,
        count: messages.length,
        more: json["@odata.nextLink"] !== undefined,
        messages,
      });
    }

    case "list_attachments": {
      const { json } = await graph.send({
        method: "GET",
        path: `${messagePath(input.message_id)}/attachments`,
        query: { $select: ATTACHMENT_SELECT },
        write: false,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "list the attachments",
      });
      const attachments = asList(json.value).map(attachmentSummary);
      return JSON.stringify({
        count: attachments.length,
        more: json["@odata.nextLink"] !== undefined,
        attachments,
      });
    }

    case "save_attachment": {
      const path = `${messagePath(input.message_id)}/attachments/${encodeURIComponent(input.attachment_id)}`;
      const { status, json } = await graph.send(
        {
          method: "GET",
          path,
          query: { $select: ATTACHMENT_SELECT },
          write: false,
          // i18n-exempt: words served to the agent, never shown to a person
          what: "read the attachment's name and size",
        },
        true,
      );
      if (status === 404) throw new OutlookGraphError("That attachment was not found.");
      const { name, type, size, kind } = attachmentSummary(json);
      if (kind !== "file") {
        throw new OutlookGraphError(
          `That attachment is ${kind === "link" ? "a link" : "an Outlook item"}, not a file, so nothing was saved. The person opens it in Outlook.`,
        );
      }
      const past = (bytes: number) =>
        new OutlookGraphError(
          `That file is ${Math.ceil(bytes / 1024 / 1024)} MB, past the ${OUTLOOK_ATTACHMENT_MAX_BYTES / 1024 / 1024} MB save_attachment saves, so nothing was saved. The person saves it in Outlook.`,
        );
      if ((size as number) > OUTLOOK_ATTACHMENT_MAX_BYTES) throw past(size as number);
      const bytes = await graph.bytes({
        method: "GET",
        path: `${path}/$value`,
        write: false,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "read the attached file",
      });
      return JSON.stringify({ name, type, content: bytes.toString("base64") });
    }

    case "list_categories": {
      const { json } = await graph.send({
        method: "GET",
        path: "me/outlook/masterCategories",
        write: false,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "list the Outlook categories",
      });
      const categories = asList(json.value).map((record) => ({
        name: cutText(str(record.displayName), 255),
        color: str(record.color),
      }));
      return JSON.stringify({ count: categories.length, categories });
    }

    case "list_folders": {
      const parent = input.parent_folder as string | undefined;
      const { json } = await graph.send({
        method: "GET",
        path: parent
          ? `${base}/mailFolders/${encodeURIComponent(parent)}/childFolders`
          : `${base}/mailFolders`,
        query: { $top: String(input.limit), $select: FOLDER_SELECT },
        write: false,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "list Outlook folders",
      });
      const folders = asList(json.value).map((record) => ({
        id: str(record.id),
        name: cutText(str(record.displayName), 255),
        parentId: str(record.parentFolderId) || null,
        children: typeof record.childFolderCount === "number" ? record.childFolderCount : 0,
        unread: typeof record.unreadItemCount === "number" ? record.unreadItemCount : 0,
        total: typeof record.totalItemCount === "number" ? record.totalItemCount : 0,
      }));
      return JSON.stringify({ count: folders.length, folders });
    }

    case "create_draft": {
      const { subject, body, body_type, to, cc, bcc, in_reply_to: inReplyTo } = input;
      const references = inReplyTo ? referencesFor(inReplyTo, input.references) : undefined;
      const { json } = await graph.send({
        method: "POST",
        path: `${base}/messages`,
        body: {
          subject,
          // i18n-exempt: Microsoft Graph body contentType enum value
          body: { contentType: body_type === "html" ? "HTML" : "Text", content: body },
          toRecipients: recipientsPayload(to),
          ccRecipients: recipientsPayload(cc),
          bccRecipients: recipientsPayload(bcc),
          ...(references
            ? {
                singleValueExtendedProperties: [
                  { id: IN_REPLY_TO_PROPERTY, value: inReplyTo },
                  { id: REFERENCES_PROPERTY, value: references.join(" ") },
                ],
              }
            : {}),
        },
        write: true,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "save the Outlook draft",
        // i18n-exempt: words served to the agent, never shown to a person
        check: "Drafts",
      });
      const id = str(json.id);
      return draftAnswer(
        json,
        subject,
        references && id ? await replyHeadersOf(graph, messagePath(id), references) : undefined,
      );
    }

    case "reply_draft":
    case "reply_all_draft": {
      const { json } = await graph.send({
        method: "POST",
        path: `${messagePath(input.message_id)}/${op === "reply_all_draft" ? "createReplyAll" : "createReply"}`,
        body: input.comment ? { comment: input.comment } : {},
        write: true,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "save the Outlook reply draft",
        // i18n-exempt: words served to the agent, never shown to a person
        check: "Drafts",
      });
      return draftAnswer(json);
    }

    case "forward_draft": {
      const { json } = await graph.send({
        method: "POST",
        path: `${messagePath(input.message_id)}/createForward`,
        body: {
          ...(input.comment ? { comment: input.comment } : {}),
          toRecipients: recipientsPayload(input.to),
        },
        write: true,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "save the Outlook forward draft",
        // i18n-exempt: words served to the agent, never shown to a person
        check: "Drafts",
      });
      return draftAnswer(json);
    }

    case "update_draft": {
      await assertDraft(
        graph,
        messagePath(input.message_id),
        // i18n-exempt: words served to the agent, never shown to a person
        "Only a saved draft can be edited, never a sent message.",
      );
      const patch: Record<string, unknown> = {};
      if (input.subject !== undefined) patch.subject = input.subject;
      if (input.body !== undefined) {
        patch.body = {
          // i18n-exempt: Microsoft Graph body contentType enum value
          contentType: input.body_type === "html" ? "HTML" : "Text",
          content: input.body,
        };
      }
      if (input.to !== undefined) patch.toRecipients = recipientsPayload(input.to);
      if (input.cc !== undefined) patch.ccRecipients = recipientsPayload(input.cc);
      if (input.bcc !== undefined) patch.bccRecipients = recipientsPayload(input.bcc);
      if (Object.keys(patch).length === 0) {
        throw new OutlookInvalidInputError(
          "Give at least one of subject, body or recipients to change.",
        );
      }
      const { json } = await graph.send({
        method: "PATCH",
        path: messagePath(input.message_id),
        body: patch,
        write: true,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "edit the Outlook draft",
        // i18n-exempt: words served to the agent, never shown to a person
        check: "Drafts",
      });
      return draftAnswer(json);
    }

    case "move_mail":
    case "archive_mail":
    case "delete_mail":
    case "discard_draft": {
      if (op === "discard_draft") {
        await assertDraft(
          graph,
          messagePath(input.message_id),
          // i18n-exempt: words served to the agent, never shown to a person
          "Only a saved draft can be discarded, never another message.",
        );
      }
      const deletes = op === "delete_mail" || op === "discard_draft";
      const destination =
        op === "move_mail"
          ? await safeFolder(graph, base, input.destination, moveRefusal())
          : op === "archive_mail"
            ? "archive"
            : "deleteditems";
      const { json } = await graph.send({
        method: "POST",
        path: `${messagePath(input.message_id)}/move`,
        body: { destinationId: destination },
        write: true,
        // i18n-exempt: words served to the agent, never shown to a person
        what: deletes ? "delete the Outlook message" : "move the Outlook message",
      });
      // A move makes a new copy with a new id; the old id no longer works.
      const id = str(json.id);
      if (!id) {
        throw new IntegrationOutcomeUnknown(
          // i18n-exempt: error message served to the crew, which stays English
          "Microsoft Graph did not return the moved message's ID. Check the mailbox before trying again.",
        );
      }
      const webLink = op === "archive_mail" ? safeWebLink(json.webLink) : undefined;
      return JSON.stringify({
        id,
        moved: true,
        ...(deletes ? { deleted: true, folder: "deleteditems" } : { destination }),
        ...(webLink ? { webLink } : {}),
      });
    }

    case "mark_read":
    case "mark_unread":
    case "flag_mail":
    case "clear_flag":
    case "complete_flag":
    case "categorize_mail":
    case "clear_categories": {
      const patch = {
        mark_read: { isRead: true },
        mark_unread: { isRead: false },
        flag_mail: { flag: { flagStatus: "flagged" } },
        clear_flag: { flag: { flagStatus: "notFlagged" } },
        complete_flag: { flag: { flagStatus: "complete" } },
        categorize_mail: { categories: input.categories },
        clear_categories: { categories: [] },
      }[op];
      const { json } = await graph.send({
        method: "PATCH",
        path: messagePath(input.message_id),
        body: patch,
        write: true,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "update the Outlook message",
      });
      return JSON.stringify({ ...messageSummary(json), id: str(json.id) || input.message_id });
    }

    case "create_folder": {
      const named = input.parent_folder as string | undefined;
      const parent = named
        ? await safeFolder(
            graph,
            base,
            named,
            // i18n-exempt: words served to the agent, never shown to a person
            new OutlookGraphError(
              "Folders are never made in Deleted Items, Recoverable Items or a folder that cannot be traced to the top of the mailbox.",
            ),
          )
        : undefined;
      const { json } = await graph.send({
        method: "POST",
        path: parent
          ? `${base}/mailFolders/${encodeURIComponent(parent)}/childFolders`
          : `${base}/mailFolders`,
        body: { displayName: input.name },
        write: true,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "create the Outlook folder",
      });
      return JSON.stringify({ id: str(json.id), name: cutText(str(json.displayName), 255) });
    }

    case "rename_folder": {
      const id = await ownedFolder(graph, base, input.folder);
      const { json } = await graph.send({
        method: "PATCH",
        path: `${base}/mailFolders/${encodeURIComponent(id)}`,
        body: { displayName: input.name },
        write: true,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "rename the Outlook folder",
      });
      return JSON.stringify({ id: str(json.id) || id, name: cutText(str(json.displayName), 255) });
    }

    case "read_profile": {
      const { json } = await graph.send({
        method: "GET",
        path: "me",
        query: {
          $select:
            "id,displayName,givenName,surname,mail,userPrincipalName,jobTitle,department,companyName,officeLocation,mobilePhone,businessPhones",
        },
        write: false,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "read the Outlook profile",
      });
      return JSON.stringify({
        name: cutText(str(json.displayName), 255),
        givenName: cutText(str(json.givenName), 128),
        surname: cutText(str(json.surname), 128),
        address: cutText(str(json.mail) || str(json.userPrincipalName), ADDRESS_MAX_CHARS),
        jobTitle: cutText(str(json.jobTitle), 255),
        department: cutText(str(json.department), 255),
        company: cutText(str(json.companyName), 255),
        office: cutText(str(json.officeLocation), 255),
        mobilePhone: cutText(str(json.mobilePhone), 64),
        businessPhones: Array.isArray(json.businessPhones)
          ? json.businessPhones.filter((p): p is string => typeof p === "string").slice(0, 5)
          : [],
      });
    }

    case "search_contacts": {
      const q = odataString(String(input.query));
      const { json } = await graph.send({
        method: "GET",
        path: `${base}/contacts`,
        query: {
          $top: String(input.limit),
          $select: "id,displayName,emailAddresses,companyName,jobTitle,mobilePhone,businessPhones",
          // i18n-exempt: words served to the agent, never shown to a person
          $filter: `startswith(displayName,'${q}') or startswith(givenName,'${q}') or startswith(surname,'${q}')`,
        },
        write: false,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "search Outlook contacts",
      });
      const contacts = asList(json.value).map((record) => ({
        id: str(record.id),
        name: cutText(str(record.displayName), 255),
        emails: asList(record.emailAddresses)
          .map((entry) => cutText(str(entry.address), ADDRESS_MAX_CHARS))
          .filter(Boolean)
          .slice(0, 5),
        company: cutText(str(record.companyName), 255),
        jobTitle: cutText(str(record.jobTitle), 255),
        mobilePhone: cutText(str(record.mobilePhone), 64),
      }));
      return JSON.stringify({ count: contacts.length, contacts });
    }

    case "read_contact": {
      const { status, json } = await graph.send(
        {
          method: "GET",
          path: `${base}/contacts/${encodeURIComponent(input.contact_id)}`,
          query: {
            $select:
              "id,displayName,givenName,surname,nickName,emailAddresses,companyName,department,jobTitle,officeLocation,mobilePhone,businessPhones,homePhones,businessAddress,homeAddress,birthday,categories,personalNotes",
          },
          write: false,
          // i18n-exempt: words served to the agent, never shown to a person
          what: "read the Outlook contact",
        },
        true,
      );
      if (status === 404) throw new OutlookGraphError("That Outlook contact was not found.");
      const words = (value: unknown, max = 255) => cutText(str(value), max);
      const phones = (value: unknown) =>
        Array.isArray(value)
          ? value.filter((phone): phone is string => typeof phone === "string").slice(0, 5)
          : [];
      const place = (value: unknown) => {
        const { street, city, state, postalCode, countryOrRegion } = asRecord(value);
        return [street, city, state, postalCode, countryOrRegion]
          .map((part) => words(part))
          .filter(Boolean)
          .join(", ");
      };
      return JSON.stringify({
        id: str(json.id) || input.contact_id,
        name: words(json.displayName),
        givenName: words(json.givenName),
        surname: words(json.surname),
        nickname: words(json.nickName),
        emails: asList(json.emailAddresses)
          .map((entry) => words(entry.address, ADDRESS_MAX_CHARS))
          .filter(Boolean),
        company: words(json.companyName),
        department: words(json.department),
        jobTitle: words(json.jobTitle),
        office: words(json.officeLocation),
        mobilePhone: words(json.mobilePhone, 64),
        businessPhones: phones(json.businessPhones),
        homePhones: phones(json.homePhones),
        businessAddress: place(json.businessAddress),
        homeAddress: place(json.homeAddress),
        birthday: safeIso(json.birthday),
        categories: Array.isArray(json.categories) ? json.categories.slice(0, 25) : [],
        notes: words(json.personalNotes, OUTLOOK_THREAD_BODY_MAX_CHARS),
      });
    }

    case "search_people": {
      const { json } = await graph.send({
        method: "GET",
        path: "me/people",
        query: {
          $top: String(input.limit),
          $search: `"${String(input.query).replace(/["\\]/g, " ")}"`,
          $select:
            "id,displayName,scoredEmailAddresses,jobTitle,companyName,department,officeLocation",
        },
        write: false,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "search the people Outlook knows",
      });
      const people = asList(json.value).map((record) => ({
        id: str(record.id),
        name: cutText(str(record.displayName), 255),
        emails: asList(record.scoredEmailAddresses)
          .map((entry) => cutText(str(entry.address), ADDRESS_MAX_CHARS))
          .filter(Boolean)
          .slice(0, 5),
        jobTitle: cutText(str(record.jobTitle), 255),
        company: cutText(str(record.companyName), 255),
        department: cutText(str(record.department), 255),
        office: cutText(str(record.officeLocation), 255),
      }));
      return JSON.stringify({ count: people.length, people });
    }

    case "search_directory": {
      const q = odataString(String(input.query));
      const { json } = await graph.send({
        method: "GET",
        path: "users",
        query: {
          $top: String(input.limit),
          $select: "id,displayName,givenName,surname,mail,userPrincipalName",
          // i18n-exempt: words served to the agent, never shown to a person
          $filter: `startswith(displayName,'${q}') or startswith(mail,'${q}') or startswith(userPrincipalName,'${q}')`,
        },
        write: false,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "search the organization directory",
      });
      const users = asList(json.value).map((record) => ({
        id: str(record.id),
        name: cutText(str(record.displayName), 255),
        address: cutText(str(record.mail) || str(record.userPrincipalName), ADDRESS_MAX_CHARS),
      }));
      return JSON.stringify({ count: users.length, users });
    }

    case "list_calendars": {
      const { json } = await graph.send({
        method: "GET",
        path: `${base}/calendars`,
        query: { $top: "50", $select: "id,name,owner,isDefaultCalendar" },
        write: false,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "list Outlook calendars",
      });
      const calendars = asList(json.value).map((record) => ({
        id: str(record.id),
        name: cutText(str(record.name), 255),
        owner: formatRecipient({ emailAddress: record.owner }) ?? null,
        isDefault: record.isDefaultCalendar === true,
      }));
      return JSON.stringify({ count: calendars.length, calendars });
    }

    case "list_events": {
      const calendar = input.calendar_id as string | undefined;
      const { json } = await graph.send({
        method: "GET",
        path: calendar
          ? `${base}/calendars/${encodeURIComponent(calendar)}/calendarView`
          : `${base}/calendarView`,
        query: {
          startDateTime: utcOf(input.start),
          endDateTime: utcOf(input.end),
          $top: String(input.limit),
          $select: "id,subject,start,end,location,organizer,isAllDay,isCancelled,showAs,webLink",
          // i18n-exempt: Microsoft Graph OData $orderby clause
          $orderby: "start/dateTime",
        },
        prefer: 'outlook.timezone="UTC"',
        write: false,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "list Outlook events",
      });
      const events = asList(json.value).map(eventSummary);
      return JSON.stringify({ count: events.length, events });
    }

    case "read_event": {
      const { status, json } = await graph.send(
        {
          method: "GET",
          path: `${base}/events/${encodeURIComponent(input.event_id)}`,
          query: {
            $select:
              "id,subject,start,end,location,organizer,attendees,isAllDay,isCancelled,showAs,sensitivity,categories,responseStatus,onlineMeeting,hasAttachments,webLink,body,bodyPreview",
          },
          prefer: `outlook.timezone="UTC", ${text}`,
          write: false,
          // i18n-exempt: words served to the agent, never shown to a person
          what: "read the Outlook event",
        },
        true,
      );
      if (status === 404) throw new OutlookGraphError("That Outlook event was not found.");
      const webLink = safeWebLink(json.webLink);
      const meeting = str(asRecord(json.onlineMeeting).joinUrl);
      return JSON.stringify({
        ...eventSummary(json),
        attendees: asList(json.attendees)
          .slice(0, EVENT_ATTENDEES_MAX)
          .map((entry) => ({
            person: formatRecipient(entry) ?? null,
            type: str(entry.type),
            answer: str(asRecord(entry.status).response),
          })),
        attendeesTotal: asList(json.attendees).length,
        answer: str(asRecord(json.responseStatus).response),
        sensitivity: str(json.sensitivity),
        categories: Array.isArray(json.categories) ? json.categories.slice(0, 25) : [],
        hasAttachments: json.hasAttachments === true,
        ...(meeting.startsWith("https://") ? { meetingLink: cutText(meeting, 1024) } : {}),
        ...(webLink ? { webLink } : {}),
        ...messageBody(json, OUTLOOK_BODY_MAX_CHARS),
      });
    }

    case "find_free_time": {
      const people = (input.people as string[] | undefined) ?? [mailbox ?? options.access.account];
      const { json } = await graph.send({
        method: "POST",
        path: `${base}/calendar/getSchedule`,
        body: {
          schedules: people,
          startTime: { dateTime: utcOf(input.start), timeZone: "UTC" },
          endTime: { dateTime: utcOf(input.end), timeZone: "UTC" },
          availabilityViewInterval: input.interval_minutes,
        },
        prefer: 'outlook.timezone="UTC"',
        write: false,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "read free and busy times",
      });
      const schedules = asList(json.value).map((record) => ({
        person: cutText(str(record.scheduleId), ADDRESS_MAX_CHARS),
        availabilityView: cutText(str(record.availabilityView), 2000),
        busy: asList(record.scheduleItems)
          .slice(0, 50)
          .map((entry) => ({
            status: str(entry.status),
            start: safeIso(asRecord(entry.start).dateTime),
            end: safeIso(asRecord(entry.end).dateTime),
          })),
      }));
      return JSON.stringify({
        intervalMinutes: input.interval_minutes,
        // i18n-exempt: words served to the agent, never shown to a person
        legend: "0 free, 1 tentative, 2 busy, 3 out of office, 4 working elsewhere",
        timeZone: "UTC",
        schedules,
      });
    }

    case "read_auto_reply":
    case "read_working_hours":
    case "read_language_and_time_zone": {
      const { json } = await graph.send({
        method: "GET",
        path: "me/mailboxSettings",
        write: false,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "read the Outlook mailbox settings",
      });
      const others = Object.keys(SETTINGS_PARTS).filter((name) => name !== op);
      // i18n-exempt: words served to the agent, never shown to a person
      return JSON.stringify({
        ...SETTINGS_PARTS[op]?.(json),
        rest: `${others.join(" and ")} read the mailbox's other settings.`,
      });
    }

    case "turn_off_auto_reply":
    case "set_auto_reply": {
      if (input.status === "scheduled" && !(input.scheduled_start && input.scheduled_end)) {
        throw new OutlookInvalidInputError(
          "A scheduled automatic reply needs scheduled_start and scheduled_end.",
        );
      }
      const status = op === "turn_off_auto_reply" ? "disabled" : input.status;
      const setting: Record<string, unknown> = {
        status,
        ...(input.external_audience !== undefined
          ? { externalAudience: input.external_audience }
          : {}),
        ...(input.internal_message !== undefined
          ? { internalReplyMessage: input.internal_message }
          : {}),
        ...(input.external_message !== undefined
          ? { externalReplyMessage: input.external_message }
          : {}),
        ...(input.status === "scheduled"
          ? {
              scheduledStartDateTime: { dateTime: utcOf(input.scheduled_start), timeZone: "UTC" },
              scheduledEndDateTime: { dateTime: utcOf(input.scheduled_end), timeZone: "UTC" },
            }
          : {}),
      };
      const { json } = await graph.send({
        method: "PATCH",
        path: `${base}/mailboxSettings`,
        body: { automaticRepliesSetting: setting },
        write: true,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "change the automatic replies",
      });
      return JSON.stringify({
        status: str(asRecord(json.automaticRepliesSetting).status) || String(status),
      });
    }

    case "list_rules": {
      const { json } = await graph.send({
        method: "GET",
        path: `${base}/mailFolders/inbox/messageRules`,
        write: false,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "list Outlook rules",
      });
      const rules = asList(json.value).map((record) => ({
        id: str(record.id),
        name: cutText(str(record.displayName), 255),
        enabled: record.isEnabled === true,
        ...(record.isReadOnly === true ? { readOnly: true } : {}),
        sequence: typeof record.sequence === "number" ? record.sequence : null,
        conditions: record.conditions ?? {},
        actions: record.actions ?? {},
      }));
      return JSON.stringify({ count: rules.length, rules });
    }

    case "create_rule": {
      const conditions = filled(ruleConditions(input));
      const actions = filled(ruleActions(input));
      assertRuleWhole(conditions, actions);
      if (actions.moveToFolder !== undefined) {
        actions.moveToFolder = await safeFolder(graph, base, input.move_to_folder, moveRefusal());
      }
      assertRuleActionsSafe(actions);
      const { json } = await graph.send({
        method: "POST",
        path: `${base}/mailFolders/inbox/messageRules`,
        body: {
          displayName: input.display_name,
          sequence: 1,
          isEnabled: true,
          conditions,
          actions,
        },
        write: true,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "create the Outlook rule",
        // i18n-exempt: words served to the agent, never shown to a person
        check: "the inbox rules",
      });
      return JSON.stringify({ id: str(json.id), name: cutText(str(json.displayName), 255) });
    }

    case "update_rule": {
      const path = `${base}/mailFolders/inbox/messageRules/${encodeURIComponent(input.rule_id)}`;
      const { rule_id: _id, ...changes } = input;
      if (Object.keys(changes).length === 0) {
        throw new OutlookInvalidInputError("Give at least one thing to change about the rule.");
      }
      const { status, json: current } = await graph.send(
        {
          method: "GET",
          path,
          write: false,
          // i18n-exempt: words served to the agent, never shown to a person
          what: "read the Outlook rule",
        },
        true,
      );
      if (status === 404) throw new OutlookGraphError("That Outlook rule was not found.");
      if (current.isReadOnly === true) {
        throw new OutlookGraphError("Outlook does not let that rule be changed here.");
      }
      // Only an action that acts refuses the rule, so the unset ones go first.
      const kept = filled(asRecord(current.actions));
      assertRuleActionsSafe(kept);
      const conditions = { ...filled(asRecord(current.conditions)), ...ruleConditions(input) };
      const actions: Record<string, unknown> = { ...kept, ...ruleActions(input) };
      assertRuleWhole(conditions, actions);
      // A folder the rule already moves to is traced too: one in Deleted Items deletes mail.
      if (holds(actions.moveToFolder)) {
        actions.moveToFolder = await safeFolder(
          graph,
          base,
          str(actions.moveToFolder),
          moveRefusal(),
        );
      }
      const { json } = await graph.send({
        method: "PATCH",
        path,
        body: {
          ...(input.display_name !== undefined ? { displayName: input.display_name } : {}),
          ...(input.enabled !== undefined ? { isEnabled: input.enabled } : {}),
          conditions,
          actions,
        },
        write: true,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "change the Outlook rule",
        // i18n-exempt: words served to the agent, never shown to a person
        check: "the inbox rules",
      });
      return JSON.stringify({
        id: str(json.id) || input.rule_id,
        name: cutText(str(json.displayName), 255),
        enabled: json.isEnabled === true,
      });
    }

    case "delete_rule": {
      await graph.send({
        method: "DELETE",
        path: `${base}/mailFolders/inbox/messageRules/${encodeURIComponent(input.rule_id)}`,
        write: true,
        // i18n-exempt: words served to the agent, never shown to a person
        what: "delete the Outlook rule",
        // i18n-exempt: words served to the agent, never shown to a person
        check: "the inbox rules",
      });
      return JSON.stringify({ deleted: true, id: input.rule_id });
    }

    default:
      throw new OutlookInvalidInputError(`Unsupported Outlook operation: ${String(op)}`);
  }
}
