import * as fs from "node:fs";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ALLOCATION_LIMIT, limitAllocations } from "../../../tests/helpers/allocationLimit";
import { longSession } from "../../../tests/helpers/longSession";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { type SessionCopier, sessionCopierCore } from "./sessionCopyThread";
import { type SessionRecordEntry, SessionRecordStore } from "./sessionRecordStore";

const SESSION = "11111111-2222-4333-8444-555555555555";

afterEach(() => {
  vi.restoreAllMocks();
});

/** A transcript half as large again as the limit. */
function largeTranscript(): string {
  const once = longSession(1);
  return longSession(Math.ceil((ALLOCATION_LIMIT * 1.5) / Buffer.byteLength(once)));
}

/**
 * The copy thread's own pass, run on this thread: the limit is set on this
 * thread's `Buffer`, which a worker does not share.
 */
const inPlace: SessionCopier = {
  pass: async (source, target) => sessionCopierCore(fs).pass(source, target),
  passWaiting: (source, target) => sessionCopierCore(fs).pass(source, target),
};

describe("a conversation larger than one allocation can hold", () => {
  it.each([
    { read: "at a turn's close", ahead: false },
    { read: "ahead of a turn's close", ahead: true },
  ])("is read whole $read", async ({ ahead }) => {
    const store = new SessionRecordStore(join(scratchDir("miko-crew-past-allocation-"), "claude"));
    const path = store.transcriptPath(SESSION);
    mkdirSync(dirname(path), { recursive: true });
    const text = largeTranscript();
    writeFileSync(path, text);
    expect(Buffer.byteLength(text)).toBeGreaterThan(ALLOCATION_LIMIT);
    const lines = text.trimEnd().split("\n");
    const last = JSON.parse(lines.at(-1) as string) as { uuid?: string; type: string };

    limitAllocations();
    if (ahead) await store.catchUp(SESSION);
    const { entries } = store.index(SESSION);
    vi.restoreAllMocks();

    expect(entries).toHaveLength(lines.length);
    expect(entries.at(-1)).toMatchObject({ type: last.type });
    expect(store.json(entries.at(-1) as SessionRecordEntry)).toBe(JSON.stringify(last));
  });

  it("is copied whole from the client's file", async () => {
    const dir = scratchDir("miko-crew-past-allocation-");
    const store = new SessionRecordStore(join(dir, "claude"), inPlace);
    const source = join(dir, "client.jsonl");
    const text = largeTranscript();
    writeFileSync(source, text);

    limitAllocations();
    const outcome = await store.mirror(SESSION, source);
    vi.restoreAllMocks();

    expect(outcome).toEqual({ kind: "copied", bytes: Buffer.byteLength(text) });
    expect(readFileSync(store.transcriptPath(SESSION), "utf8") === text).toBe(true);
  });
});
