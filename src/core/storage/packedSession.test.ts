import {
  appendFileSync,
  closeSync,
  existsSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  truncateSync,
  utimesSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  claudeConversation,
  piConversation,
  writeConversation,
} from "../../../tests/helpers/savedConversation";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { linePieces, linesHolding } from "./lineScan";
import {
  holdUnpacked,
  keptStat,
  openKeptApart,
  packConversation,
  readKept,
  withoutPacking,
  withUnpacked,
} from "./packedSession";
import {
  claudeCallsBetween,
  readSession,
  SessionFollower,
  SessionStepper,
  sessionDialectAt,
  sessionEntriesBetween,
  sessionEntryAt,
  sessionFilesIn,
  sessionOffsetAfter,
} from "./sessionReader";
import { SessionRecordStore } from "./sessionRecordStore";

/**
 * The ask: compress the conversation files of closed tasks "while every
 * screen still reads them and a reopened task resumes as before", and check
 * the compressed copy before the original goes.
 */

const SESSION = "b0cd136b-1ae0-4fc3-b4e1-3c8a17807411";
/** Past two of the 4 MB frames a packed conversation is made of. */
const TURNS = 460;
const always = () => true;

function conversation(text = claudeConversation(SESSION, TURNS), name = `${SESSION}.jsonl`) {
  const dir = join(scratchDir("packed-session-"), "sessions");
  const file = join(dir, name);
  writeConversation(file, text);
  utimesSync(file, 1_790_000_000, 1_790_000_000);
  return { dir, file, text, packed: `${file}.zst` };
}

/** What every kind of reader answers for a conversation, its folder's listing included. */
async function readings(dir: string, file: string) {
  const { path: _path, ...session } = readSession(file);
  const follower = new SessionFollower(file);
  await follower.readAhead();
  const { size, mtimeMs } = keptStat(file);
  const stepper = new SessionStepper(file);
  const steps: unknown[] = [];
  for (;;) {
    const step = stepper.next(700_000);
    steps.push(...step.entries);
    if (!step.more) break;
  }
  const pieces: { start: number; bytes: number }[] = [];
  const handle = await openKeptApart(file);
  for await (const { start, lines } of linePieces(handle, { from: 5_000_000 }))
    pieces.push({ start, bytes: lines.length });
  await handle.close();
  const middle = Date.UTC(2026, 11, 13, 9, 0, 300);
  return {
    files: sessionFilesIn(dir),
    size,
    mtimeMs,
    session,
    followed: follower.read().entries,
    steps,
    pieces,
    dialect: sessionDialectAt(file),
    holding: [...linesHolding(file, "part 401")].length,
    entry: sessionEntryAt(file, session.entries.at(-1)?.id as string),
    after: sessionOffsetAfter(file, middle),
    between: sessionEntriesBetween(file, 0, middle, middle + 5000),
    calls: claudeCallsBetween(file, 0, size),
  };
}

describe("a packed conversation", () => {
  it.each([
    ["a Claude client's transcript", claudeConversation(SESSION, TURNS), `${SESSION}.jsonl`],
    ["a Pi session", piConversation("01a0cce0", TURNS), "2026-12-13T09-39-10-769Z_01a0cce0.jsonl"],
  ])(
    "reads the same through every reader as before it was packed: %s",
    async (_what, text, name) => {
      const { dir, file } = conversation(text, name);
      const before = await readings(dir, file);
      expect(before.session.entries.length).toBeGreaterThan(TURNS);

      const done = await packConversation(file, always);

      expect(readdirSync(dir)).toEqual([`${name}.zst`]);
      expect(done?.before).toBe(Buffer.byteLength(text));
      expect(done?.after).toBeLessThan(Buffer.byteLength(text) / 4);
      expect(await readings(dir, file)).toEqual(before);
      expect(readKept(file).equals(Buffer.from(text))).toBe(true);
    },
  );

  it("reads the same through the Claude record's store", async () => {
    const { dir, file } = conversation();
    const look = async () => {
      const store = new SessionRecordStore(dir);
      await store.catchUp(SESSION);
      const entry = store.index(SESSION).byUuid.get("a-411");
      if (!entry) throw new Error("The record holds no entry a-411.");
      return {
        has: store.has(SESSION),
        entries: store.entries(SESSION).length,
        index: store.index(SESSION).entries.map((entry) => entry.uuid),
        whole: store.json(entry),
      };
    };
    const before = await look();
    await packConversation(file, always);
    expect(await look()).toEqual(before);
    expect(before.whole).toContain("I check part 411.");
  });

  it("keeps the file's mode and time, and gives both back when it is unpacked", async () => {
    const { dir, file, text, packed } = conversation();
    await packConversation(file, always);
    expect(statSync(packed).mode & 0o777).toBe(process.platform === "win32" ? 0o666 : 0o600);
    expect(statSync(packed).mtimeMs).toBe(1_790_000_000_000);

    await withUnpacked(dir, async () => {
      expect(readdirSync(dir)).toEqual([`${SESSION}.jsonl`]);
      expect(readFileSync(file, "utf8")).toBe(text);
      expect(statSync(file).mtimeMs).toBe(1_790_000_000_000);
    });
  });

  it("refuses a damaged file instead of answering part of it", async () => {
    const { file, packed } = conversation();
    await packConversation(file, always);
    const bytes = readFileSync(packed);
    bytes[1000] = (bytes[1000] ?? 0) ^ 0xff;
    writeFileSync(packed, bytes);
    expect(() => readKept(file)).toThrow();
    truncateSync(packed, bytes.length - 20);
    expect(() => keptStat(file)).toThrow("cannot be read");
  });
});

describe("packing a conversation", () => {
  it("leaves it whole and unpacked when a line came while it was packed", async () => {
    const { dir, file, text } = conversation();
    let asked = 0;
    const done = await packConversation(file, () => {
      // Asked before each piece it reads: the line lands while the copy is being made.
      if (++asked === 3) appendFileSync(file, '{"type":"user"}\n');
      return true;
    });
    expect(done).toBeUndefined();
    expect(readdirSync(dir)).toEqual([`${SESSION}.jsonl`]);
    expect(readFileSync(file, "utf8")).toBe(`${text}{"type":"user"}\n`);
  });

  // The constraint: "check the compressed copy before removing the original".
  it("keeps the conversation when what was written does not read back as it", async () => {
    const { dir, file, text, packed } = conversation();
    let asked = 0;
    const packing = packConversation(file, () => {
      if (++asked === 3) {
        // The disk hands back another byte than the one written to it.
        const bytes = readFileSync(`${packed}.next`);
        const at = 1000;
        const fd = openSync(`${packed}.next`, "r+");
        writeSync(fd, Buffer.from([(bytes[at] ?? 0) ^ 0xff]), 0, 1, at);
        closeSync(fd);
      }
      return true;
    });
    await expect(packing).rejects.toThrow();
    expect(asked).toBeGreaterThanOrEqual(3);
    expect(readdirSync(dir)).toEqual([`${SESSION}.jsonl`]);
    expect(readFileSync(file, "utf8")).toBe(text);
  });

  it("leaves it unpacked when its task is opened meanwhile", async () => {
    const { dir, file, text } = conversation();
    let hold: ReturnType<typeof holdUnpacked> | undefined;
    let asked = 0;
    const packing = packConversation(file, () => {
      if (++asked === 3) hold = holdUnpacked(dir);
      return true;
    });
    expect(await packing).toBeUndefined();
    // Nothing was packed yet, so the open did not have to wait.
    expect(hold?.ready).toBeUndefined();
    expect(readFileSync(file, "utf8")).toBe(text);

    expect(await packConversation(file, always)).toBeUndefined();
    hold?.release();
    expect(await packConversation(file, always)).toBeDefined();
  });

  // INA-771: a computer that runs work deletes a closed task's folder at its home's word,
  // which may come while the pass writes into it.
  it("lets a folder be deleted only once nothing is written into it", async () => {
    const { dir, file } = conversation();
    const packing = packConversation(file, always);
    await expect
      .poll(() => readdirSync(dir), { interval: 1 })
      .toContain(`${SESSION}.jsonl.zst.next`);
    const found = await withoutPacking(dir, () => {
      const names = readdirSync(dir);
      rmSync(dir, { recursive: true });
      return names;
    });
    expect(found).toEqual([`${SESSION}.jsonl`]);
    await packing;
    expect(existsSync(dir)).toBe(false);
  });

  it("starts over what a quit left half written", async () => {
    const { dir, file, text, packed } = conversation();
    writeFileSync(`${packed}.next`, "half");
    await packConversation(file, always);
    expect(readdirSync(dir)).toEqual([`${SESSION}.jsonl.zst`]);
    writeFileSync(`${file}.next`, "half");
    await withUnpacked(dir, async () => {});
    expect(readdirSync(dir)).toEqual([`${SESSION}.jsonl`]);
    expect(readFileSync(file, "utf8")).toBe(text);
  });
});

// A copy of the client's own file can come after its conversation was packed.
describe("a conversation found both plain and packed", () => {
  async function both(plain: (text: string) => string) {
    const kept = conversation();
    await packConversation(kept.file, always);
    writeFileSync(kept.file, plain(kept.text));
    return kept;
  }

  it("goes on from the longer one when it holds the other whole", async () => {
    const longer = await both((text) => `${text}{"type":"user"}\n`);
    await withUnpacked(longer.dir, async () => {});
    expect(readdirSync(longer.dir)).toEqual([`${SESSION}.jsonl`]);
    expect(readFileSync(longer.file, "utf8")).toBe(`${longer.text}{"type":"user"}\n`);

    const shorter = await both((text) => text.slice(0, 5_000_000));
    await withUnpacked(shorter.dir, async () => {});
    expect(readdirSync(shorter.dir)).toEqual([`${SESSION}.jsonl`]);
    expect(readFileSync(shorter.file, "utf8")).toBe(shorter.text);
  });

  it("keeps both when they differ, so neither is lost", async () => {
    const { dir, file, packed } = await both(() => '{"type":"user","uuid":"other"}\n');
    expect(await packConversation(file, always)).toBeUndefined();
    await withUnpacked(dir, async () => {});
    expect(existsSync(packed)).toBe(true);
    expect(readFileSync(file, "utf8")).toBe('{"type":"user","uuid":"other"}\n');
  });
});
