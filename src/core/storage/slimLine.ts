/**
 * The scrub of one saved conversation line (docs/task-retention.md, "The
 * limit on packed conversations"): tool results and the Claude client's and
 * Pi's copies of them, pictures and thinking go; words and tool calls stay.
 *
 * No imports: the offline scripts load it through Node's type stripping.
 */

// i18n-exempt: written into the saved conversation, which a resumed model reads
export const REMOVED_OUTPUT_NOTE = "[Tool output removed to save disk space]";
// i18n-exempt: written into the saved conversation, which a resumed model reads
export const REMOVED_PICTURE_NOTE = "[Picture removed to save disk space]";

type Json = Record<string, unknown>;

function record(value: unknown): Json | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : undefined;
}

const isThinking = (type: unknown) => type === "thinking" || type === "redacted_thinking";

function isPicture(value: Json): boolean {
  if (value.type !== "image") return false;
  return [value.data, record(value.source)?.data, record(value.file)?.base64].some(
    (data) => typeof data === "string",
  );
}

/**
 * OpenAI refuses a replayed call whose item id (`call|fc_…`) has lost its
 * reasoning; without that half the call replays as another model's does.
 */
const pairless = (id: unknown) => (typeof id === "string" ? (id.split("|")[0] ?? id) : id);

function slimmed(value: unknown): unknown {
  if (Array.isArray(value)) {
    const next = value.filter((item) => !isThinking(record(item)?.type)).map(slimmed);
    return next.length === value.length && next.every((item, at) => item === value[at])
      ? value
      : next;
  }
  const fields = record(value);
  if (!fields) return value;
  if (isPicture(fields)) return { type: "text", text: REMOVED_PICTURE_NOTE };
  // A call's own arguments are what it did, whatever they hold.
  if (fields.type === "toolCall") {
    const id = pairless(fields.id);
    return id === fields.id ? value : { ...fields, id };
  }
  if (fields.type === "tool_use" || fields.type === "server_tool_use") return value;
  if (fields.type === "tool_result") {
    return fields.content === REMOVED_OUTPUT_NOTE
      ? value
      : { ...fields, content: REMOVED_OUTPUT_NOTE };
  }
  let changed = false;
  const next: Json = {};
  for (const [key, item] of Object.entries(fields)) {
    const done = slimmed(item);
    changed ||= done !== item;
    next[key] = done;
  }
  return changed ? next : value;
}

/** A Pi result message with its output and `details`, Pi's own copy of it, gone. */
function slimmedPiResult(message: Json): Json {
  const { details: _details, ...kept } = message;
  return {
    ...kept,
    ...(message.toolCallId === undefined ? {} : { toolCallId: pairless(message.toolCallId) }),
    content: [{ type: "text", text: REMOVED_OUTPUT_NOTE }],
  };
}

function slimmedEntry(entry: Json): Json {
  const message = record(entry.message);
  if (entry.type === "message" && message?.role === "toolResult") {
    return { ...entry, message: slimmedPiResult(message) };
  }
  const { toolUseResult: _copy, ...rest } = entry;
  // The client's copy of the arguments it sent stays as written.
  const { wireToolInputs, ...others } = rest;
  const next = slimmed(others) as Json;
  return wireToolInputs === undefined ? next : { ...next, wireToolInputs };
}

/**
 * The line without what a scrub drops, or the line itself when there is
 * nothing to drop. A line that would not be written back byte for byte is
 * never touched, so every value kept is spelled as it was.
 */
export function slimLine(line: string): string {
  let entry: Json | undefined;
  try {
    entry = record(JSON.parse(line));
  } catch {
    return line;
  }
  if (!entry || JSON.stringify(entry) !== line) return line;
  const next = JSON.stringify(slimmedEntry(entry));
  // Key order can move with `wireToolInputs`, which alone drops nothing.
  return next.length < line.length ? next : line;
}

/**
 * A line's words and actions, in order: what anyone said and every tool
 * call, read apart from the scrub so a rewrite is checked against it.
 */
export function wordsAndActions(line: string): string {
  let entry: Json | undefined;
  try {
    entry = record(JSON.parse(line));
  } catch {
    return line;
  }
  if (!entry) return line;
  const found: unknown[] = [];
  const content = (value: unknown) => {
    if (typeof value === "string") found.push(value);
    if (!Array.isArray(value)) return;
    for (const item of value) {
      const block = record(item);
      if (block?.type === "text" && block.text !== REMOVED_PICTURE_NOTE) found.push(block.text);
      else if (block?.type === "toolCall") found.push([block.name, block.arguments]);
      else if (block?.type === "tool_use" || block?.type === "server_tool_use")
        found.push([block.name, block.input]);
    }
  };
  const message = record(entry.message);
  if (message && message.role !== "toolResult") content(message.content);
  const attachment = record(entry.attachment);
  if (attachment?.type === "queued_command") content(attachment.prompt);
  for (const key of ["summary", "content", "lastPrompt", "wireToolInputs"]) {
    if (entry[key] !== undefined) found.push(entry[key]);
  }
  return JSON.stringify([entry.type, entry.timestamp, found]);
}
