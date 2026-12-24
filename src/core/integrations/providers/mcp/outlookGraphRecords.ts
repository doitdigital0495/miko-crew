import { OUTLOOK_LIST_LIMIT_MAX, OUTLOOK_SUBJECT_MAX_CHARS } from "@shared/outlook";
import { cutText } from "@shared/textCut";

/** What the Outlook connector answers of the records Microsoft Graph returns: bounded, plain text. */

const PREVIEW_MAX_CHARS = 500;
export const ADDRESS_MAX_CHARS = 256;
const RECIPIENTS_LIST_MAX = 25;

export function formatRecipient(entry: unknown): string | undefined {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return undefined;
  const emailAddress = (entry as { emailAddress?: unknown }).emailAddress;
  if (!emailAddress || typeof emailAddress !== "object" || Array.isArray(emailAddress)) {
    return undefined;
  }
  const address =
    typeof (emailAddress as { address?: unknown }).address === "string"
      ? (emailAddress as { address: string }).address.trim()
      : "";
  const name =
    typeof (emailAddress as { name?: unknown }).name === "string"
      ? (emailAddress as { name: string }).name.trim()
      : "";
  if (!address && !name) return undefined;
  const combined =
    name && address && name.toLowerCase() !== address.toLowerCase()
      ? `${name} <${address}>`
      : address || name;
  return cutText(combined.replace(/[\r\n]+/g, " "), ADDRESS_MAX_CHARS);
}

export function formatRecipients(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  for (const entry of list.slice(0, RECIPIENTS_LIST_MAX)) {
    const formatted = formatRecipient(entry);
    if (formatted) out.push(formatted);
  }
  return out;
}

function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (whole, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower === "nbsp") return " ";
    if (lower === "amp") return "&";
    if (lower === "lt") return "<";
    if (lower === "gt") return ">";
    if (lower === "quot") return '"';
    if (lower === "apos" || lower === "#39") return "'";
    if (lower.startsWith("#x")) {
      const code = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(code) && code >= 32 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : whole;
    }
    if (lower.startsWith("#")) {
      const code = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(code) && code >= 32 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : whole;
    }
    return whole;
  });
}

/** Convert an HTML email body safely to plain text with scripts/styles removed. */
export function sanitizeOutlookBody(content: string, contentType: string): string {
  let text = content;
  if (contentType.toLowerCase() === "html") {
    text = text
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<head\b[^>]*>[\s\S]*?<\/head\s*>/gi, " ")
      .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, " ")
      .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, "\n")
      .replace(/<[^>]+>/g, " ");
    text = decodeHtmlEntities(text);
  }
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function safeIso(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? cutText(value.trim(), 64) : null;
}

export function safeSubject(value: unknown): string {
  return typeof value === "string"
    ? cutText(value.replace(/[\r\n]+/g, " ").trim(), OUTLOOK_SUBJECT_MAX_CHARS)
    : "";
}

export function safeWebLink(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  try {
    const url = new URL(value.trim());
    if (
      url.protocol === "https:" &&
      (url.hostname === "outlook.office.com" ||
        url.hostname === "outlook.office365.com" ||
        url.hostname === "outlook.live.com")
    ) {
      return cutText(url.href, 1024);
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function asList(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(asRecord) : [];
}

export function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function messageSummary(record: Record<string, unknown>): Record<string, unknown> {
  const flag = asRecord(record.flag);
  return {
    id: str(record.id),
    subject: safeSubject(record.subject),
    from: formatRecipient(record.from) ?? null,
    to: formatRecipients(record.toRecipients),
    receivedAt: safeIso(record.receivedDateTime),
    sentAt: safeIso(record.sentDateTime),
    isRead: record.isRead === true,
    isDraft: record.isDraft === true,
    hasAttachments: record.hasAttachments === true,
    ...(str(record.parentFolderId) ? { folderId: str(record.parentFolderId) } : {}),
    ...(str(flag.flagStatus) ? { flag: str(flag.flagStatus) } : {}),
    ...(Array.isArray(record.categories) ? { categories: record.categories.slice(0, 25) } : {}),
    preview:
      typeof record.bodyPreview === "string"
        ? cutText(record.bodyPreview.replace(/\s+/g, " ").trim(), PREVIEW_MAX_CHARS)
        : "",
  };
}

/** Apart from messageSummary, which the marks, flags and categories answer with too. */
export function messageReferences(record: Record<string, unknown>): Record<string, unknown> {
  const webLink = safeWebLink(record.webLink);
  return {
    replyTo: formatRecipients(record.replyTo),
    ...(str(record.conversationId) ? { conversationId: str(record.conversationId) } : {}),
    ...(str(record.internetMessageId) ? { internetMessageId: str(record.internetMessageId) } : {}),
    ...(webLink ? { webLink } : {}),
  };
}

/** A message as a list answers it, with the folder it was listed from when one was. */
export function listed(json: Record<string, unknown>, folder?: string): Record<string, unknown>[] {
  return asList(json.value)
    .slice(0, OUTLOOK_LIST_LIMIT_MAX)
    .map((record) => ({
      ...messageSummary(record),
      ...messageReferences(record),
      ...(folder ? { folder } : {}),
    }));
}

/** A message's plain text, cut to `limit` characters. */
export function messageBody(
  record: Record<string, unknown>,
  limit: number,
): { body: string; truncated: boolean } {
  const raw = asRecord(record.body);
  const contentType = typeof raw.contentType === "string" ? raw.contentType : "text";
  const content =
    typeof raw.content === "string"
      ? sanitizeOutlookBody(raw.content, contentType)
      : str(record.bodyPreview).trim();
  const truncated = content.length > limit;
  return { body: truncated ? cutText(content, limit) : content, truncated };
}

/** A calendar event as a list answers it. */
export function eventSummary(record: Record<string, unknown>): Record<string, unknown> {
  return {
    id: str(record.id),
    subject: safeSubject(record.subject),
    start: safeIso(asRecord(record.start).dateTime),
    end: safeIso(asRecord(record.end).dateTime),
    timeZone: "UTC",
    location: cutText(str(asRecord(record.location).displayName), 255),
    organizer: formatRecipient(record.organizer) ?? null,
    isAllDay: record.isAllDay === true,
    isCancelled: record.isCancelled === true,
    showAs: str(record.showAs),
  };
}

/** An attachment as list_attachments answers it: `kind` says whether save_attachment can save it. */
export function attachmentSummary(record: Record<string, unknown>): Record<string, unknown> {
  const type = str(record["@odata.type"]);
  return {
    id: str(record.id),
    name: cutText(str(record.name).replace(/[\r\n]+/g, " "), 255),
    type: cutText(str(record.contentType), 255),
    size: typeof record.size === "number" ? record.size : 0,
    isInline: record.isInline === true,
    kind: type.endsWith("fileAttachment")
      ? "file"
      : type.endsWith("referenceAttachment")
        ? "link"
        : "item",
  };
}
