import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { frameServedInput, typedWords } from "@shared/servedFrame";
import { afterEach, expect, it, vi } from "vitest";
import { ALLOCATION_LIMIT, limitAllocations } from "../../../tests/helpers/allocationLimit";
import { longSession } from "../../../tests/helpers/longSession";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { PIECE_BYTES } from "../storage/lineScan";
import { SessionRecordStore } from "../storage/sessionRecordStore";
import { ClaudeSessionRecord } from "./claudeSessionRecord";
import { ClaudeTranscriptLookup } from "./claudeTranscript";

const FROM = "11111111-2222-4333-8444-555555555555";
const TO = "66666666-7777-4888-8999-000000000000";
const LONG = "INA-204 is merged and its crewmate is idle. ".repeat(400);

afterEach(() => {
  vi.restoreAllMocks();
});

const line = (uuid: string, entry: Record<string, unknown>) =>
  `${JSON.stringify({ isSidechain: false, ...entry, uuid, timestamp: "2026-12-29T08:00:00.000Z", sessionId: FROM })}\n`;

/** A turn as the client writes it: the served prompt, a call, its long answer and the last words. */
const turn = (n: number) => [
  line(`prompt-${n}`, {
    type: "user",
    message: {
      role: "user",
      content: frameServedInput([
        { kind: "user", origin: "captain", body: `[user]\n${typedWords(`Words in turn ${n}.`)}` },
      ]).text,
    },
  }),
  line(`call-${n}`, {
    type: "assistant",
    message: {
      role: "assistant",
      content: [
        { type: "tool_use", id: `toolu_${n}`, name: "mcp__mikocrew__crew_status", input: {} },
      ],
    },
  }),
  line(`answer-${n}`, {
    type: "user",
    message: {
      role: "user",
      content: [{ type: "tool_result", tool_use_id: `toolu_${n}`, content: LONG }],
    },
  }),
  line(`said-${n}`, {
    type: "assistant",
    message: { role: "assistant", content: [{ type: "text", text: `Said in turn ${n}.` }] },
  }),
];

// INA-729: a late turn on a transcript over 2 GiB went on uncut, since the file was read in one buffer.
it("cuts a late turn's conversation larger than one allocation can hold", async () => {
  const dir = scratchDir("miko-crew-late-cut-past-allocation-");
  const lookup = new ClaudeTranscriptLookup(join(dir, "account"), dir);
  const file = lookup.expectedPath(FROM);
  const kept = line("kept-by-the-summary", {
    type: "assistant",
    message: { role: "assistant", content: [{ type: "text", text: "Kept as it was." }] },
  });
  const boundary = line("boundary", {
    type: "system",
    subtype: "compact_boundary",
    compactMetadata: { preservedMessages: { uuids: ["kept-by-the-summary"] } },
  });
  // Longer than two reads, between the summary and the earlier line it points at.
  const longLine = line("long", {
    type: "user",
    message: { role: "user", content: "x".repeat(2.5 * PIECE_BYTES) },
  });
  const turns = [1, 2, 3, 4, 5, 6, 7, 8].flatMap(turn);
  const once = longSession(1);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(
    file,
    [
      longSession(Math.ceil((ALLOCATION_LIMIT * 1.5) / Buffer.byteLength(once))),
      kept,
      longLine,
      boundary,
      ...turns,
    ].join(""),
  );
  expect(statSync(file).size).toBeGreaterThan(ALLOCATION_LIMIT);
  const store = new SessionRecordStore(join(dir, "record"));
  const record = new ClaudeSessionRecord(
    store,
    lookup,
    { now: () => Date.UTC(2026, 11, 29, 10) } as never,
    () => {},
  );

  limitAllocations();
  const cut = await record.cut(FROM, TO, async () => true);
  vi.restoreAllMocks();

  expect(cut).toBe(true);
  const copy = readFileSync(lookup.expectedPath(TO), "utf8").trimEnd().split("\n");
  const renamed = (was: string) => was.trimEnd().replace(FROM, TO);
  expect(copy).toHaveLength(2 + turns.length);
  expect(copy.slice(0, 2)).toEqual([kept, boundary].map(renamed));
  // The last three turns stay whole; an earlier one loses its long answer alone.
  expect(copy.slice(-12)).toEqual(turns.slice(-12).map(renamed));
  expect(copy.filter((each) => each.includes(LONG))).toHaveLength(3);
  expect(copy[2]).toBe(renamed(turns[0] as string));
  expect(copy[4]).toContain('"uuid":"answer-1"');
  expect(readFileSync(store.transcriptPath(TO), "utf8").trimEnd().split("\n")).toEqual(copy);
});
