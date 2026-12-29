import type { FileHandle } from "node:fs/promises";
import { isFramedInput } from "@shared/servedFrame";
import {
  type AnsweredCall,
  type CutTally,
  cutAnswer,
  editedBlocks,
  inputEdits,
  newTally,
  wholeFrom,
  worthCutting,
} from "../session/lateTurnCut";
import { linePieces, linePiecesBack, linesOf } from "../storage/lineScan";

/**
 * The cut copy of a Claude client's transcript a late first mate turn goes on
 * in (`session/lateTurnCut.ts`; docs/claude-client.md, "A late turn's cut
 * copy"): the conversation from its last summary on, under another session
 * id. A line with nothing to cut keeps its bytes but for that id, which every
 * line names, so its uuids and the chain between them are the original's.
 */

type Json = Record<string, unknown>;

export type CutCopy = {
  text: string;
  /** How many lines came from the original: the ones a reader of both has already read. */
  lines: number;
};

const BOUNDARY = Buffer.from('"subtype":"compact_boundary"');

/**
 * What the client recorded of its own requests and queue. They repeat the
 * conversation's words, long answers included, and a request recorded before
 * the cut matches none the copy makes.
 */
const OWN_RECORDS = new Set([
  "api-request",
  "api-request-blob",
  "api-request-shape",
  "queue-operation",
  "last-prompt",
]);

/**
 * The copy of the transcript open at `source` under `to`, or undefined when a
 * cut would take too little off. It is read a piece at a time, and only the
 * lines the copy keeps are held.
 */
export async function cutCopyOf(
  source: FileHandle,
  from: string,
  to: string,
): Promise<CutCopy | undefined> {
  const summary = await lastSummary(source);
  const kept: { line: string; entry: Json }[] = [];
  for await (const piece of linePieces(source, { from: summary ?? 0, unfinished: true })) {
    for (const line of linesOf(piece.lines)) {
      const entry = parsed(line);
      if (entry && !OWN_RECORDS.has(String(entry.type))) kept.push({ line, entry });
    }
  }
  const tally = newTally();
  const whole = wholeFrom(kept.flatMap(({ entry }, index) => (opensTurn(entry) ? [index] : [])));
  if (whole === undefined) return undefined;
  const calls = new Map<string, AnsweredCall>();
  const lines = summary === undefined ? [] : await preservedLines(source, summary, kept[0]?.entry);
  for (const [index, { line, entry }] of kept.entries()) {
    collectCalls(entry, calls);
    const cut = index < whole ? cutEntry(entry, calls, tally) : undefined;
    lines.push(cut ? JSON.stringify(cut) : line);
  }
  if (!worthCutting(tally)) return undefined;
  const text = lines
    .map((line) => `${line.replaceAll(`"sessionId":"${from}"`, `"sessionId":"${to}"`)}\n`)
    .join("");
  return { text, lines: lines.length };
}

/** Where the line of the last summary starts, or undefined when the conversation has none. */
async function lastSummary(source: FileHandle): Promise<number | undefined> {
  for await (const { start, lines } of linePiecesBack(source, (await source.stat()).size)) {
    const at = lines.lastIndexOf(BOUNDARY);
    if (at >= 0) return start + lines.lastIndexOf(0x0a, at) + 1;
  }
  return undefined;
}

/** A torn last line, from a client stopped mid-write, is no entry and is left out. */
function parsed(line: string): Json | undefined {
  try {
    return record(JSON.parse(line));
  } catch {
    return undefined;
  }
}

function record(value: unknown): Json | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : undefined;
}

/**
 * The lines from before the summary that it still points at: the client keeps
 * the last messages it folded as they were, names them on the summary's own
 * line, and reads them from where they stand.
 */
async function preservedLines(
  source: FileHandle,
  summary: number,
  boundary: Json | undefined,
): Promise<string[]> {
  const preserved = record(record(boundary?.compactMetadata)?.preservedMessages);
  const missing = new Set(
    [preserved?.allUuids, preserved?.uuids].flatMap((list) => (Array.isArray(list) ? list : [])),
  );
  const found = new Map<number, string>();
  if (missing.size === 0) return [];
  // From the end: they are the last messages before the summary, after what can be many megabytes.
  for await (const { start, lines } of linePiecesBack(source, summary)) {
    for (const id of missing) {
      const line = lineOf(lines, id);
      if (!line) continue;
      found.set(start + line.start, line.text);
      missing.delete(id);
    }
    if (missing.size === 0) break;
  }
  return [...found].sort(([a], [b]) => a - b).map(([, line]) => line);
}

/** The last of these lines that is the entry `id` names, not one that only mentions it. */
function lineOf(lines: Buffer, id: unknown): { start: number; text: string } | undefined {
  const named = Buffer.from(`"uuid":"${id}"`);
  let at = lines.lastIndexOf(named);
  while (at >= 0) {
    const start = lines.lastIndexOf(0x0a, at) + 1;
    const end = lines.indexOf(0x0a, at);
    const text = lines.toString("utf8", start, end < 0 ? lines.length : end);
    if (parsed(text)?.uuid === id) return { start, text };
    at = start === 0 ? -1 : lines.lastIndexOf(named, start - 1);
  }
  return undefined;
}

function textBlocks(content: unknown): string[] {
  if (typeof content === "string") return [content];
  if (!Array.isArray(content)) return [];
  return content.flatMap((part) => {
    const block = record(part);
    return block?.type === "text" && typeof block.text === "string" ? [block.text] : [];
  });
}

/** A prompt the app served, which starts a turn; a steer into a running turn is an attachment instead. */
function opensTurn(entry: Json): boolean {
  if (entry.type !== "user" || entry.isMeta === true || entry.isSidechain === true) return false;
  return isFramedInput(textBlocks(record(entry.message)?.content).join(""));
}

function collectCalls(entry: Json, calls: Map<string, AnsweredCall>): void {
  const content = record(entry.message)?.content;
  if (entry.type !== "assistant" || !Array.isArray(content)) return;
  for (const part of content) {
    const block = record(part);
    if (block?.type === "tool_use" && typeof block.id === "string")
      calls.set(block.id, { name: String(block.name), input: block.input });
  }
}

/** The entry with what goes replaced, or undefined when nothing in it goes. */
function cutEntry(
  entry: Json,
  calls: ReadonlyMap<string, AnsweredCall>,
  tally: CutTally,
): Json | undefined {
  if (entry.type === "attachment") return cutSteer(entry, tally);
  const message = record(entry.message);
  if (entry.type !== "user" || !message) return undefined;
  const content = message.content;
  const input = cutInput(content, tally);
  if (input) return { ...entry, message: { ...message, content: input.content } };
  if (!Array.isArray(content)) return undefined;
  const at = Date.parse(String(entry.timestamp));
  let note: string | undefined;
  const results = content.map((part) => {
    const result = record(part);
    if (result?.type !== "tool_result") return part;
    const words = textBlocks(result.content).join("");
    const made = cutAnswer(calls.get(String(result.tool_use_id)), words, at, tally);
    if (made === undefined) return part;
    note = made;
    return { ...result, content: answerContent(result.content, note) };
  });
  if (note === undefined) return undefined;
  const next: Json = { ...entry, message: { ...message, content: results } };
  // The client's own copy of the same answer, beside the message.
  const copy = entry.toolUseResult;
  if (typeof copy === "string" || Array.isArray(copy))
    next.toolUseResult = answerContent(copy, note);
  return next;
}

/** An answer's note in place of its text; a picture in it stays. */
function answerContent(content: unknown, note: string): unknown {
  if (!Array.isArray(content)) return note;
  return [{ type: "text", text: note }, ...content.filter((part) => record(part)?.type !== "text")];
}

function cutInput(content: unknown, tally: CutTally): { content: unknown } | undefined {
  const blocks = textBlocks(content);
  const edits = inputEdits(blocks.join(""), tally);
  if (edits.length === 0) return undefined;
  const cut = editedBlocks(blocks, edits);
  if (typeof content === "string") return { content: cut[0] };
  let next = 0;
  return {
    content: (content as unknown[]).flatMap((part) => {
      const block = record(part);
      if (block?.type !== "text" || typeof block.text !== "string") return [part];
      const text = cut[next++] ?? "";
      if (text === block.text) return [part];
      return text === "" ? [] : [{ ...block, text }];
    }),
  };
}

/**
 * A steer the client folded into a running turn. The client keeps the words
 * it sent for it beside the prompt (`rendered`), wrapped in its own, and
 * sends those again on a resume, so what goes from the prompt goes there too.
 */
function cutSteer(entry: Json, tally: CutTally): Json | undefined {
  const attachment = record(entry.attachment);
  if (attachment?.type !== "queued_command") return undefined;
  const text = textBlocks(attachment.prompt).join("");
  const edits = inputEdits(text, tally);
  const cut = cutInput(attachment.prompt, newTally());
  if (!cut) return undefined;
  const swaps = edits.map((edit) => [text.slice(edit.start, edit.end), edit.text] as const);
  const next: Json = { ...entry, attachment: { ...attachment, prompt: cut.content } };
  for (const key of ["rendered", "renderedInHumanTurn"])
    if (key in entry) next[key] = swapped(entry[key], swaps);
  return next;
}

function swapped(value: unknown, swaps: readonly (readonly [string, string])[]): unknown {
  if (typeof value === "string")
    return swaps.reduce((text, [from, to]) => text.split(from).join(to), value);
  if (Array.isArray(value)) return value.map((item) => swapped(item, swaps));
  const fields = record(value);
  if (!fields) return value;
  return Object.fromEntries(
    Object.entries(fields).map(([key, item]) => [key, swapped(item, swaps)]),
  );
}
