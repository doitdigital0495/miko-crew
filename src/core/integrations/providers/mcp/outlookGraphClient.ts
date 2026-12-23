import { OUTLOOK_ATTACHMENT_MAX_BYTES, type OutlookAccess } from "@shared/outlook";
import { cutText } from "@shared/textCut";
import { IntegrationOutcomeUnknown } from "../../binding";

/**
 * The one way the Outlook connector reaches Microsoft Graph
 * (`outlookGraph.ts` names the routes): the origin, the bounded reads, the
 * refusal of sending routes and what a lost or refused answer says.
 */

const GRAPH_ORIGIN = "https://graph.microsoft.com";
const GRAPH_TIMEOUT_MS = 20_000;
/** An attachment's bytes take longer than an answer's words. */
const GRAPH_FILE_TIMEOUT_MS = 50_000;
const GRAPH_MAX_RESPONSE_BYTES = 512 * 1024;

export class OutlookUnauthorizedError extends Error {}
export class OutlookInvalidInputError extends Error {}
export class OutlookGraphError extends Error {}

export type OutlookGraphFetchOptions = {
  graphBaseUrl?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
};

/** The fetch options plus what the row's sign-in lets an action reach. */
export type OutlookGraphOptions = OutlookGraphFetchOptions & { access: OutlookAccess };

function normalizeGraphOrigin(override?: string): string {
  if (!override) return GRAPH_ORIGIN;
  let url: URL;
  try {
    url = new URL(override);
  } catch {
    throw new OutlookGraphError("Invalid Outlook Graph base URL.");
  }
  const isLoopback =
    url.protocol === "http:" &&
    (url.hostname === "127.0.0.1" || url.hostname === "localhost" || url.hostname === "[::1]");
  if (url.protocol !== "https:" && !isLoopback) {
    throw new OutlookGraphError("Outlook Graph URL must use https or loopback http.");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new OutlookGraphError("Outlook Graph URL must not contain credentials or query.");
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

async function readBounded(response: Response, limit: number): Promise<Buffer> {
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel().catch(() => undefined);
        throw new OutlookGraphError("Microsoft Graph returned a response larger than allowed.");
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}

async function readGraphJson(
  response: Response,
  limit = GRAPH_MAX_RESPONSE_BYTES,
): Promise<Record<string, unknown>> {
  const text = (await readBounded(response, limit)).toString("utf8");
  if (!text.trim()) return {};
  try {
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    throw new OutlookGraphError("Microsoft Graph returned unreadable JSON.");
  }
}

function graphErrorSummary(status: number, body: Record<string, unknown>): string {
  const err = body.error;
  if (err && typeof err === "object" && !Array.isArray(err)) {
    const code =
      typeof (err as { code?: unknown }).code === "string"
        ? cutText((err as { code: string }).code, 64)
        : "";
    if (code) return `status ${status} (${code})`;
  }
  // i18n-exempt: HTTP status summary included in Error messages for logs and crew
  return `status ${status}`;
}

/** Verify live Mail.ReadWrite access right after sign-in without requiring User.Read. */
export async function verifyOutlookMailboxAccess(
  accessToken: string,
  options: OutlookGraphFetchOptions = {},
): Promise<void> {
  const origin = normalizeGraphOrigin(options.graphBaseUrl);
  const url = `${origin}/v1.0/me/mailFolders/inbox/messages?$top=1&$select=id`;
  let response: Response;
  try {
    response = await (options.fetch ?? fetch)(url, {
      method: "GET",
      redirect: "error",
      credentials: "omit",
      headers: {
        // i18n-exempt: HTTP Bearer authorization header
        authorization: `Bearer ${accessToken}`,
        accept: "application/json",
      },
      signal: AbortSignal.timeout(options.timeoutMs ?? GRAPH_TIMEOUT_MS),
    });
  } catch {
    throw new OutlookGraphError("Could not reach Microsoft Graph to verify Outlook access.");
  }
  if (response.status === 401) throw new OutlookUnauthorizedError("Outlook sign-in was refused.");
  if (!response.ok) {
    const body = await readGraphJson(response).catch(() => ({}));
    throw new OutlookGraphError(
      `Outlook mailbox verification failed (${graphErrorSummary(response.status, body)}). Check that Mail.ReadWrite is consented.`,
    );
  }
  await readBounded(response, GRAPH_MAX_RESPONSE_BYTES);
}

/** Paths no route of this client may ever reach: the sending and immediate-send routes. */
const SENDING_PATH =
  /(?:^|\/)(?:sendMail|send|reply|replyAll|forward|microsoft\.graph\.send[^/]*)$/i;

/** Refuse a Graph path that would send mail, before any request is made. */
export function assertNotASendingRoute(path: string): void {
  if (SENDING_PATH.test(path.split("?")[0] as string)) {
    throw new OutlookGraphError("This Outlook connector never sends mail.");
  }
}

export type GraphCall = {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  /** Path under `/v1.0/`, with no query. */
  path: string;
  query?: Record<string, string>;
  body?: unknown;
  prefer?: string;
  /** A request that changes the mailbox: a lost answer leaves the outcome unknown. */
  write: boolean;
  /** What the call does, for error words ("save the Outlook draft"). */
  what: string;
  /** Where to look when the outcome is unknown ("Drafts"). */
  check?: string;
  /** The most bytes read of the answer, when it may be larger than usual. */
  maxBytes?: number;
};

type Reply = { status: number; json: Record<string, unknown> };

function encodedQuery(query: Record<string, string> | undefined): string {
  const parts = Object.entries(query ?? {}).map(
    ([key, value]) => `${key}=${encodeURIComponent(value)}`,
  );
  return parts.length > 0 ? `?${parts.join("&")}` : "";
}

export class Graph {
  readonly origin: string;
  readonly fetchFn: typeof fetch;
  readonly timeoutMs: number;
  constructor(
    readonly accessToken: string,
    readonly options: OutlookGraphOptions,
  ) {
    this.origin = normalizeGraphOrigin(options.graphBaseUrl);
    this.fetchFn = options.fetch ?? fetch;
    this.timeoutMs = options.timeoutMs ?? GRAPH_TIMEOUT_MS;
  }

  /** The `me` or `users/{mailbox}` prefix for the action's mailbox. */
  base(mailbox: string | undefined): string {
    if (
      mailbox === undefined ||
      mailbox.toLowerCase() === this.options.access.account.toLowerCase()
    ) {
      return "me";
    }
    return `users/${encodeURIComponent(mailbox)}`;
  }

  private unknown(call: GraphCall, reason: string): IntegrationOutcomeUnknown {
    return new IntegrationOutcomeUnknown(
      // i18n-exempt: error message served to the crew, which stays English
      `${reason} while trying to ${call.what}. Check ${call.check ?? "the mailbox"} before trying again.`,
    );
  }

  private async request(
    call: GraphCall,
    file = false,
    timeoutMs = file ? Math.max(this.timeoutMs, GRAPH_FILE_TIMEOUT_MS) : this.timeoutMs,
  ): Promise<Response> {
    assertNotASendingRoute(call.path);
    const url = `${this.origin}/v1.0/${call.path}${encodedQuery(call.query)}`;
    let response: Response;
    try {
      response = await this.fetchFn(url, {
        method: call.method,
        redirect: "error",
        credentials: "omit",
        headers: {
          // i18n-exempt: HTTP Bearer authorization header
          authorization: `Bearer ${this.accessToken}`,
          accept: file ? "*/*" : "application/json",
          ...(call.body !== undefined ? { "content-type": "application/json" } : {}),
          ...(call.prefer ? { prefer: call.prefer } : {}),
        },
        ...(call.body !== undefined ? { body: JSON.stringify(call.body) } : {}),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      if (call.write) {
        // The request left for Microsoft Graph: never retry automatically.
        throw this.unknown(
          call,
          error instanceof Error && error.name === "TimeoutError"
            ? // i18n-exempt: words served to the agent, never shown to a person
              "Timed out waiting for Microsoft Graph"
            : // i18n-exempt: words served to the agent, never shown to a person
              "Lost connection to Microsoft Graph",
        );
      }
      // i18n-exempt: error message served to the crew, which stays English
      throw new OutlookGraphError(`Could not reach Microsoft Graph to ${call.what}.`);
    }
    if (response.status === 401) throw new OutlookUnauthorizedError("Outlook sign-in expired.");
    if (call.write && response.status >= 500) {
      // i18n-exempt: words served to the agent, never shown to a person
      throw this.unknown(call, `Microsoft Graph returned status ${response.status}`);
    }
    return response;
  }

  async send(call: GraphCall, accept404 = false): Promise<Reply> {
    const response = await this.request(call);
    let json: Record<string, unknown>;
    try {
      json = await readGraphJson(response, call.maxBytes);
    } catch (error) {
      if (call.write && response.ok) {
        // i18n-exempt: words served to the agent, never shown to a person
        throw this.unknown(call, "Microsoft Graph returned an unreadable answer");
      }
      throw error;
    }
    if (response.status === 404 && accept404) return { status: 404, json };
    if (!response.ok) {
      // i18n-exempt: error message served to the crew, which stays English
      throw new OutlookGraphError(
        `Outlook could not ${call.what} (${graphErrorSummary(response.status, json)}).`,
      );
    }
    return { status: response.status, json };
  }

  /** A file's own bytes, read as they are rather than as JSON. */
  async bytes(call: GraphCall, timeoutMs?: number): Promise<Buffer> {
    const response = await this.request(call, true, timeoutMs);
    if (!response.ok) {
      const json = await readGraphJson(response).catch(() => ({}));
      // i18n-exempt: error message served to the crew, which stays English
      throw new OutlookGraphError(
        `Outlook could not ${call.what} (${graphErrorSummary(response.status, json)}).`,
      );
    }
    return readBounded(response, OUTLOOK_ATTACHMENT_MAX_BYTES);
  }
}
