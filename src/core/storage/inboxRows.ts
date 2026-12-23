import { createHash } from "node:crypto";
import type { CrewResponse, ResponseRequest, SavedCrewResponse } from "@shared/crewResponses";
import { SERVED_ORIGINS, type ServedOrigin } from "@shared/servedFrame";
import type { WakeBody, WakeEnvelope } from "../orchestrator/wakes";

/**
 * What the inbox's rows hold (`inboxStore.ts`, their one writer): the wake
 * envelope in a payload column, its content identity, and each table's row
 * read back.
 */

/** The content identity of prose (the `content_hash` column of a `{v, text}` row). */
export function inboxContentHash(payload: string): string {
  return createHash("sha256").update(payload).digest("hex");
}

/** The payload's schema version (migration 48): every row carries it. */
export const WAKE_ENVELOPE_VERSION = 1;

/**
 * The content identity a wake is deduped by: `{origin, ref, facts}` for a
 * typed wake (the ref is the lane's, matched by the query), and the text's
 * own hash for prose - so a prose row from before the envelope still
 * dedupes the same prose after it.
 */
export function wakeIdentity(body: WakeBody, origin: ServedOrigin | null): string {
  if (typeof body === "string") return inboxContentHash(body);
  return inboxContentHash(canonicalJson({ origin, facts: body.facts }));
}

export function encodeWake(body: WakeBody): string {
  return JSON.stringify(
    typeof body === "string"
      ? { v: WAKE_ENVELOPE_VERSION, text: body }
      : { v: WAKE_ENVELOPE_VERSION, facts: body.facts, ways: body.ways },
  );
}

/**
 * A payload column read back as the envelope's body. A row that is not an
 * envelope - prose an older build wrote after this one migrated the table -
 * is read as the prose it is.
 */
export function decodeWake(payload: string): Pick<WakeEnvelope, "v" | "facts" | "ways" | "text"> {
  try {
    const parsed = JSON.parse(payload) as unknown;
    if (isEnvelope(parsed)) {
      return {
        v: WAKE_ENVELOPE_VERSION,
        ...(parsed.facts !== undefined ? { facts: parsed.facts } : {}),
        ...(parsed.ways !== undefined ? { ways: parsed.ways } : {}),
        ...(parsed.text !== undefined ? { text: parsed.text } : {}),
      };
    }
  } catch {
    // Not JSON: prose.
  }
  return { v: WAKE_ENVELOPE_VERSION, text: payload };
}

function isEnvelope(value: unknown): value is Partial<WakeEnvelope> {
  if (typeof value !== "object" || value === null) return false;
  const envelope = value as Record<string, unknown>;
  if (envelope.v !== WAKE_ENVELOPE_VERSION) return false;
  if (typeof envelope.text === "string") return true;
  const facts = envelope.facts as Record<string, unknown> | null | undefined;
  return typeof facts === "object" && facts !== null && typeof facts.kind === "string";
}

/** JSON with every object's keys sorted, so equal facts hash equal whatever built them. */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, entry: unknown) =>
    typeof entry === "object" && entry !== null && !Array.isArray(entry)
      ? Object.fromEntries(
          Object.entries(entry as Record<string, unknown>).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0,
          ),
        )
      : entry,
  );
}

export type InboxRow = WakeEnvelope & {
  id: number;
  recipient: string;
  createdAt: number;
  /** Set while a live session holds the row, awaiting the handling ack. */
  deliveredAt: number | null;
  attempts: number;
  lastAttemptAt: number | null;
  /** Task-lane ladder spent: surfaced loudly, retries stopped. */
  escalatedAt: number | null;
  /** Provider failures this row has met since it last went through (the honest retry). */
  failures: number;
  failingSince: number | null;
  /** When the row is next due; null means now. */
  nextAttemptAt: number | null;
  /** Turns serving this row that a quit or crash cut short; each was given its attempt back. */
  cuts: number;
  /** Provider failures in a row this row met with the same words (`STUCK_REFUSAL_LIMIT`). */
  refusals: number;
  /** When its lane stopped retrying, stuck at its provider; null while it is not. */
  stuckAt: number | null;
  /** Unexpected ends of the app in a row that cut a turn serving this row (`CRASH_HOLD_LIMIT`). */
  crashes: number;
  /** Beside `stuckAt`: the unexpected ends that held the lane; null for a lane stuck at its provider. */
  stuckCrashes: number | null;
};

export type ResponseRequestRow = {
  id: string;
  inbox_id: number;
  source_session: string | null;
  source_message: string | null;
  target_task: string;
  target_session: string | null;
  body: string;
  card_json: string | null;
  state: ResponseRequest["state"];
  created_at: number;
};

export function responseRequestOf(row: ResponseRequestRow): ResponseRequest {
  return {
    id: row.id,
    inboxId: row.inbox_id,
    sourceSession: row.source_session,
    sourceMessage: row.source_message,
    targetTask: row.target_task,
    targetSession: row.target_session,
    body: row.body,
    card: row.card_json ? JSON.parse(row.card_json) : null,
    state: row.state,
    createdAt: row.created_at,
  };
}

export type SavedCrewResponseRow = {
  response_id: string;
  request_id: string;
  contributor_task: string;
  contributor_session: string | null;
  status: CrewResponse["status"];
  text: string;
  at: number;
  wake_id: number;
  delivered_at: number | null;
  handled_at: number | null;
  card_message_id: number | null;
};

export function savedCrewResponseOf(row: SavedCrewResponseRow): SavedCrewResponse {
  return {
    responseId: row.response_id,
    requestId: row.request_id,
    contributorTask: row.contributor_task,
    contributorSession: row.contributor_session,
    status: row.status,
    text: row.text,
    at: row.at,
    wakeId: row.wake_id,
    deliveredAt: row.delivered_at,
    handledAt: row.handled_at,
    ...(row.card_message_id !== null ? { cardMessageId: row.card_message_id } : {}),
  };
}

export type Row = {
  id: number;
  recipient: string;
  payload: string;
  created_at: number;
  delivered_at: number | null;
  attempts: number;
  last_attempt_at: number | null;
  escalated_at: number | null;
  failures: number | null;
  failing_since: number | null;
  next_attempt_at: number | null;
  cuts: number | null;
  refusals: number | null;
  stuck_at: number | null;
  crashes: number | null;
  stuck_crashes: number | null;
  ref: string | null;
  origin: string | null;
};

export function originOf(value: string | null): ServedOrigin | null {
  return SERVED_ORIGINS.find((origin) => origin === value) ?? null;
}

export function fromRow(row: Row): InboxRow {
  return {
    ...decodeWake(row.payload),
    id: row.id,
    recipient: row.recipient,
    createdAt: row.created_at,
    deliveredAt: row.delivered_at,
    attempts: row.attempts,
    lastAttemptAt: row.last_attempt_at,
    escalatedAt: row.escalated_at,
    failures: row.failures ?? 0,
    failingSince: row.failing_since,
    nextAttemptAt: row.next_attempt_at,
    cuts: row.cuts ?? 0,
    refusals: row.refusals ?? 0,
    stuckAt: row.stuck_at ?? null,
    crashes: row.crashes ?? 0,
    stuckCrashes: row.stuck_crashes ?? null,
    ref: row.ref,
    origin: originOf(row.origin),
  };
}
