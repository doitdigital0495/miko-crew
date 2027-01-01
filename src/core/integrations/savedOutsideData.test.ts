import { randomBytes } from "node:crypto";
import {
  appendFileSync,
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { appendFile, open, readFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { BANK_DATA_FENCE, BANK_DATA_KEPT } from "@shared/bank";
import { GOOGLE_DATA_KEPT } from "@shared/integrations";
import { fencedAnswer, GOOGLE_DATA_FENCE } from "@shared/outsideData";
import { outsideDataDeletedNote } from "@shared/savedOutsideData";
import { frameServedInput } from "@shared/servedFrame";
import { X_CONTENT, X_DATA_FENCE } from "@shared/x";
import { Type } from "typebox";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { outsidePlaces } from "../../../tests/helpers/outsidePlaces";
import {
  CALL_REASON,
  cleanup,
  DAY,
  LENA,
  NOTE,
  SESSION,
  world,
} from "../../../tests/helpers/savedOutsideWorld";
import { ClaudeSessionRecord } from "../claude/claudeSessionRecord";
import { ClaudeTranscriptLookup, encodeClaudeProjectDir } from "../claude/claudeTranscript";
import { renderWake } from "../orchestrator/wakes";
import { appendOverflow, initOverflowDir, JOB_OUTPUT_TAG, overflowFilePath } from "../overflow";
import { crewmateSessionsDir, crewmateTempDir } from "../paths";
import { createScheduleTools } from "../pi/scheduleTools";
import { serveAnswerFiles } from "../session/answerFiles";
import { FIRSTMATE_RECIPIENT } from "../storage/inboxStore";
import { packConversation, readKept } from "../storage/packedSession";
import { SessionRecordStore } from "../storage/sessionRecordStore";
import { HANDOVER_IN_DIR_NAME } from "../tasks/handoverFiles";
import { KeptFilesStore } from "../tasks/keptFilesStore";
import { seedTask } from "../tasks/seedTask";
import { FIRSTMATE_READER, SavedOutsideData } from ".";
import { GMAIL_MESSAGE_EVENT } from "./providers/google/gmail";

// The tests that set this check what ships switched off (`widerOutsideDeletion.ts`).
const wider = vi.hoisted(() => {
  // The worker's setup already loaded the scrubber with the real switch, which this file's stand-in must reach.
  vi.resetModules();
  return { on: false };
});
vi.mock("../storage/widerOutsideDeletion", () => ({
  get WIDER_OUTSIDE_DELETION() {
    return wider.on;
  },
}));
afterEach(() => {
  wider.on = false;
});

// Every node:fs call still runs; a test reads which synchronous writes the app made.
vi.mock("node:fs", { spy: true });
// And which files it opened to read.
vi.mock("node:fs/promises", { spy: true });

/**
 * INF-952: "A person can delete the Gmail and Calendar content Miko Crew
 * saved without purging every task ... and Google-derived content is not
 * kept indefinitely." The captain's answers: a due passage is replaced
 * with a note and the conversation stays ("Yes, replace the passage and
 * keep the conversation"), 30 days after it was read ("30 days, the same
 * as Claude's own sweep").
 *
 * Gmail is the stand-in (`tests/helpers/googleStandIn.ts`), answering in
 * the shapes Google documents, through the real integrations service and
 * INF-951's fence; each answer is saved where Pi, the Claude client and
 * the app's copy of it save one.
 */

afterEach(async () => {
  for (const run of cleanup.splice(0).reverse()) await run();
});

describe("words from outside in saved conversations", () => {
  it("replace a crewmate's Gmail answer 30 days after it was read, and keep one read since", async () => {
    const w = await world();
    const first = await w.crewReads("task-1");
    w.append(w.piFile, w.piTurn("call-1", first));
    w.clock.now += 20 * DAY;
    const second = await w.crewReads("task-1");
    w.append(w.piFile, w.piTurn("call-2", second));
    const unchanged = readFileSync(w.piFile, "utf8");

    // Day 29: nothing is due yet, and nothing is read or written.
    w.clock.now += 9 * DAY;
    await w.saved.sweep();
    expect(readFileSync(w.piFile, "utf8")).toBe(unchanged);
    expect(w.released).toEqual([]);

    // Past day 30 of the first read, its answer goes; the second stays.
    w.clock.now += 1 * DAY + 2 * 60 * 60 * 1000;
    await w.saved.sweep();
    const lines = readFileSync(w.piFile, "utf8").trimEnd().split("\n");
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe(unchanged.split("\n")[0]);
    expect(JSON.parse(lines[1] ?? "").message.content).toEqual([
      { type: "text", text: `exit 0\n${NOTE}` },
    ]);
    expect(lines.slice(2)).toEqual(unchanged.trimEnd().split("\n").slice(2));
    expect(lines[3]).toContain("Payment is due by Nov 4");
    expect(w.released).toEqual(["task-1"]);

    // The ledger names who read when, never what: the second read is still to come.
    const ledger = readFileSync(join(w.paths.integrationsDir, "outside-reads.json"), "utf8");
    expect(ledger).not.toContain("Lena");
    expect(w.reads.due(w.clock.now + 30 * DAY)).toEqual(["task-1"]);
  });

  // "Google-derived content is not kept indefinitely" (INF-952) holds for a closed
  // task's packed conversation too, also one packed after the pass listed it.
  it.each(["before the pass", "while the pass reads it"])(
    "go from a closed task's conversation packed %s",
    async (when) => {
      const w = await world();
      w.append(w.piFile, w.piTurn("call-1", await w.crewReads("task-1")));
      const before = readFileSync(w.piFile, "utf8").split("\n");
      const pack = () => packConversation(w.piFile, () => true);
      if (when === "before the pass") await pack();
      else
        vi.mocked(open).mockImplementationOnce(async (...args) => {
          await pack();
          const { open: real } =
            await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
          return real(...args);
        });
      w.clock.now += 30 * DAY + 60 * 60 * 1000;
      await w.saved.sweep();

      expect(existsSync(w.piFile)).toBe(false);
      const after = readKept(w.piFile).toString("utf8").split("\n");
      expect(after).toHaveLength(before.length);
      expect(after[0]).toBe(before[0]);
      expect(JSON.parse(after[1] ?? "").message.content).toEqual([
        { type: "text", text: `exit 0\n${NOTE}` },
      ]);
      expect(w.reads.due(w.clock.now)).toEqual([]);
    },
  );

  // INF-2466, the captain's answer: a saved attachment stays "until day 30 or
  // the task closes, whichever is first; Delete Gmail and Calendar content
  // removes it at once".
  it("remove a saved attachment from the task's hand-over folder after 30 days, and the rest at once on the captain's delete", async () => {
    const w = await world();
    const first = await w.crewSaves("task-1", randomBytes(4_096));
    w.clock.now += 20 * DAY;
    const second = await w.crewSaves("task-1", randomBytes(2_048));
    expect(first).toContain(join(crewmateTempDir(w.paths, "task-1"), HANDOVER_IN_DIR_NAME));

    w.clock.now += 9 * DAY;
    await w.saved.sweep();
    expect([existsSync(first), existsSync(second)]).toEqual([true, true]);

    w.clock.now += 1 * DAY + 2 * 60 * 60 * 1000;
    await w.saved.sweep();
    expect([existsSync(first), existsSync(second)]).toEqual([false, true]);
    expect(w.reads.filesOf("task-1").map((entry) => entry.file)).toEqual([
      second.split("/").at(-1),
    ]);

    await w.saved.deleteNow();
    expect(existsSync(second)).toBe(false);
    expect(w.reads.filesOf("task-1")).toEqual([]);
  });

  // INA-490: a move copies the hand-over folder and leaves the originals here, which nothing names once
  // the other computer's copy is gone.
  it("remove a moved task's due attachment from the folder it left here too", async () => {
    const w = await world();
    seedTask(w.tasks, {
      id: "task-3",
      title: "File the invoice there",
      status: "running",
      deviceId: "875ece86-3e09-4c54-a108-15fafad9b31b",
    });
    const left = await w.crewSaves("task-3", randomBytes(1_024));
    w.clock.now += 31 * DAY;
    w.placed.answers.push("unchanged");
    await w.saved.sweep();
    expect(existsSync(left)).toBe(false);
  });

  // INA-559, the same attachment saved again on the other computer, which gives both saves one name.
  it("remove a moved task's due attachment from the folder it left here though the task saved it again there, and spare that later copy", async () => {
    const w = await world();
    seedTask(w.tasks, {
      id: "task-3",
      title: "File the invoice there",
      status: "running",
      deviceId: "875ece86-3e09-4c54-a108-15fafad9b31b",
    });
    const left = await w.crewSaves("task-3", randomBytes(1_024));
    const file = left.split("/").at(-1) ?? "";
    w.clock.now += 5 * DAY;
    w.reads.saved("task-3", file, GOOGLE_DATA_FENCE, w.clock.now);
    const later = w.clock.now;

    w.clock.now += 26 * DAY;
    w.placed.answers.push("unchanged");
    await w.saved.sweep();
    expect(existsSync(left)).toBe(false);
    expect(w.placed.calls).toEqual([{ task: "task-3", files: [] }]);
    expect(w.reads.filesOf("task-3")).toEqual([{ file, label: GOOGLE_DATA_FENCE, at: later }]);
  });

  // INF-17555: "When a saved attachment in a task's own hand-over folder cannot be removed, that
  // conversation's due Google words still go, the file is tried again later".
  // Stands in on every system for a file another program holds open: a folder with something in it is not removed.
  const holdOpen = (file: string) => {
    rmSync(file);
    mkdirSync(file);
    writeFileSync(join(file, "held"), "made-up bytes");
  };
  const letGoOf = (file: string) => {
    rmSync(file, { recursive: true });
    writeFileSync(file, "made-up bytes");
  };

  it("go while a saved attachment cannot be removed, which is tried again without reading the conversation again", async () => {
    wider.on = true;
    const w = await world();
    w.append(w.piFile, w.piTurn("call-1", await w.crewReads("task-1")));
    const attachment = await w.crewSaves("task-1", randomBytes(4_096));
    holdOpen(attachment);
    w.clock.now += 31 * DAY;
    await w.saved.sweep();
    expect(readFileSync(w.piFile, "utf8")).not.toContain("Payment is due by Nov 4");
    expect(w.reads.filesOf("task-1")).toHaveLength(1);

    const listed = w.listings.count;
    w.clock.now += 60_000;
    await w.saved.sweep();
    expect(w.listings.count).toBe(listed);
    expect(w.reads.filesOf("task-1")).toHaveLength(1);

    letGoOf(attachment);
    w.clock.now += 60_000;
    await w.saved.sweep();
    expect(existsSync(attachment)).toBe(false);
    expect(w.reads.filesOf("task-1")).toEqual([]);
    expect(w.listings.count).toBe(listed);
  });

  // INF-19921: a takeover's ledger may list no file at all, so the answer that saved one is all that
  // says it is there: "a pass that replaces that answer can remove the file it names".
  it("wait with a saved attachment no ledger lists until both can go", async () => {
    wider.on = true;
    const w = await world();
    const folder = join(crewmateTempDir(w.paths, "task-1"), HANDOVER_IN_DIR_NAME);
    const attachment = join(folder, "0123456789abcdef-invoice-2214.pdf");
    const brief = join(folder, "00112233445566aa-brief.pdf");
    mkdirSync(folder, { recursive: true });
    for (const file of [attachment, brief]) writeFileSync(file, "made-up bytes");
    const said = JSON.stringify({ name: "00112233445566aa-brief.pdf", size: 13, path: attachment });
    w.append(
      w.piFile,
      w.piTurn(
        "call-1",
        fencedAnswer(said, {
          label: GOOGLE_DATA_FENCE,
          value: "8c70499a67b71008",
          at: w.clock.now,
        }),
      ),
    );
    w.reads.note("task-1", w.clock.now, GOOGLE_DATA_FENCE);
    holdOpen(attachment);
    w.clock.now += 31 * DAY;
    await w.saved.sweep();
    expect(readFileSync(w.piFile, "utf8")).toContain("invoice-2214.pdf");

    letGoOf(attachment);
    w.clock.now += 60 * 60_000;
    await w.saved.sweep();
    expect(readFileSync(w.piFile, "utf8")).not.toContain("invoice-2214.pdf");
    expect(existsSync(attachment)).toBe(false);
    // The answer only repeats this one's name: someone handed it to the task.
    expect(existsSync(brief)).toBe(true);
  });

  // INF-19921: "a file a crewmate saved from Google or X twice is now removed when the first answer
  // that names it comes due, though the second save restarted its days".
  it.each([
    { says: "the newer answer", listed: false },
    // As while the command that saved it again still runs, so no conversation holds its answer yet.
    { says: "the ledger", listed: true },
  ])(
    "leave an attachment saved again its newer days, where only $says tells of them",
    async ({ listed }) => {
      wider.on = true;
      const w = await world();
      const bytes = randomBytes(4_096);
      const answers = async () => {
        const path = await w.crewSaves("task-1", bytes);
        if (!listed) w.reads.removed("task-1", [basename(path)]);
        const fence = { label: GOOGLE_DATA_FENCE, value: "8c70499a67b71008", at: w.clock.now };
        return { path, answer: fencedAnswer(JSON.stringify({ path }), fence) };
      };
      const first = await answers();
      w.append(w.piFile, w.piTurn("call-1", first.answer));
      w.clock.now += 24 * DAY;
      const second = await answers();
      expect(second.path).toBe(first.path);
      if (!listed) w.append(join(dirname(w.piFile), "s2.jsonl"), w.piTurn("call-2", second.answer));

      // A turn keeps the first sweep from finishing, so the next one skips the file it found nothing due in.
      w.clock.now += 7 * DAY;
      w.holding.add("task-1");
      await w.saved.sweep();
      expect(readFileSync(w.piFile, "utf8")).toContain("invoice-2214.pdf");
      expect(existsSync(first.path)).toBe(true);
      w.holding.clear();
      w.clock.now += 60_000;
      await w.saved.sweep();
      expect(readFileSync(w.piFile, "utf8")).not.toContain("invoice-2214.pdf");
      expect(existsSync(first.path)).toBe(true);

      w.clock.now += 24 * DAY;
      await w.saved.sweep();
      expect(existsSync(first.path)).toBe(false);
    },
  );

  it("go on Google's own delete while a saved attachment cannot be removed, which goes at the first sweep that can", async () => {
    wider.on = true;
    const w = await world();
    w.append(w.piFile, w.piTurn("call-1", await w.crewReads("task-1")));
    const attachment = await w.crewSaves("task-1", randomBytes(4_096));
    holdOpen(attachment);
    // Counted as one that follows, since its attachment is still there.
    expect(await w.saved.deleteNow(GOOGLE_DATA_FENCE)).toEqual({ conversations: 0, waiting: 1 });
    expect(readFileSync(w.piFile, "utf8")).not.toContain("Payment is due by Nov 4");

    letGoOf(attachment);
    w.clock.now += 60_000;
    await w.saved.sweep();
    expect(existsSync(attachment)).toBe(false);
    expect(w.reads.filesOf("task-1")).toEqual([]);
  });

  // INF-17555: "a task whose computer is no longer listed is not read again every minute for a
  // saved file nobody can remove".
  it("go once from the copy of a computer no longer on the list, whose saved attachment brings no later sweep back", async () => {
    const w = await world();
    seedTask(w.tasks, {
      id: "task-3",
      title: "File the invoice there",
      status: "cancelled",
      deviceId: "875ece86-3e09-4c54-a108-15fafad9b31b",
    });
    const copy = join(crewmateSessionsDir(w.paths, "task-3"), "s1.jsonl");
    w.append(copy, w.piTurn("call-1", await w.crewReads("task-3")));
    await w.crewSaves("task-3", randomBytes(1_024));
    w.clock.now += 31 * DAY;
    await w.saved.sweep();
    expect(readFileSync(copy, "utf8")).not.toContain("Payment is due by Nov 4");

    const listed = w.listings.count;
    w.clock.now += 60_000;
    await w.saved.sweep();
    expect(w.listings.count).toBe(listed);
    expect(w.placed.calls).toHaveLength(1);
  });

  it("name a due attachment to the computer that runs its task, and keep it listed until that computer took the order", async () => {
    const w = await world();
    seedTask(w.tasks, {
      id: "task-3",
      title: "File the invoice there",
      status: "running",
      deviceId: "875ece86-3e09-4c54-a108-15fafad9b31b",
    });
    const there = (await w.crewSaves("task-3", randomBytes(1_024))).split("/").at(-1);
    w.clock.now += 31 * DAY;
    // Not updated yet: it follows on a later pass.
    w.placed.answers.push({ computer: "Kun's Mac mini", until: "update" }, "unchanged");
    await w.saved.sweep();
    expect(w.placed.calls).toEqual([{ task: "task-3", files: [there] }]);
    expect(w.reads.filesOf("task-3").map((entry) => entry.file)).toEqual([there]);

    w.clock.now += 60_000;
    await w.saved.sweep();
    expect(w.placed.calls.at(-1)).toEqual({ task: "task-3", files: [there] });
    expect(w.reads.filesOf("task-3")).toEqual([]);
  });

  it("wait for a crewmate still working, and clean its conversation once it pauses", async () => {
    const w = await world();
    w.append(w.piFile, w.piTurn("call-1", await w.crewReads("task-1")));
    w.clock.now += 31 * DAY;
    w.busy.add("task-1");
    await w.saved.sweep();
    expect(readFileSync(w.piFile, "utf8")).toContain("Payment is due by Nov 4");
    expect(w.released).toEqual([]);

    w.busy.delete("task-1");
    w.clock.now += 60_000;
    await w.saved.sweep();
    expect(readFileSync(w.piFile, "utf8")).not.toContain("Payment is due by Nov 4");
    expect(w.released).toEqual(["task-1"]);
  });

  // Windows holds a file with no permission bits to take away.
  it.skipIf(process.platform === "win32")(
    "wait in a file that could not be read while the conversation's others go, and go once it can be",
    async () => {
      const w = await world();
      const locked = join(dirname(w.piFile), "2026-09-20T15-00-00-000Z_00a09ddd.jsonl");
      w.append(w.piFile, w.piTurn("call-1", await w.crewReads("task-1")));
      w.append(locked, w.piTurn("call-2", await w.crewReads("task-1")));
      chmodSync(locked, 0o000);
      w.clock.now += 31 * DAY;
      expect(await w.saved.deleteNow()).toEqual({ conversations: 0, waiting: 1 });
      chmodSync(locked, 0o600);
      expect(readFileSync(w.piFile, "utf8")).not.toContain("Payment is due by Nov 4");
      expect(readFileSync(locked, "utf8")).toContain("Payment is due by Nov 4");

      w.clock.now += 60_000;
      await w.saved.sweep();
      expect(readFileSync(locked, "utf8")).not.toContain("Payment is due by Nov 4");
    },
  );

  it("go from a line cut short with more of the conversation written after it", async () => {
    wider.on = true;
    const w = await world();
    const turn = w.piTurn("call-1", await w.crewReads("task-1"));
    // Pi ends a cut last line with a newline when it opens the conversation again, and writes on after it.
    w.append(w.piFile, turn.slice(0, turn.indexOf("by Nov 4")));
    w.append(w.piFile, w.piTurn("call-2", "nothing new", "git status"));
    const [call, cut, ...later] = readFileSync(w.piFile, "utf8").split("\n");
    expect(cut).toContain("Payment is due");

    w.clock.now += 31 * DAY;
    await w.saved.sweep();
    const [first, cleaned, ...rest] = readFileSync(w.piFile, "utf8").split("\n");
    expect(cleaned).not.toContain("Lena Ortiz");
    expect(cleaned).toContain(NOTE);
    expect([first, ...rest]).toEqual([call, ...later]);
  });

  it("go from a last line cut short in the copy of a computer no longer on the list, and stay in one still being written here", async () => {
    wider.on = true;
    const w = await world();
    seedTask(w.tasks, {
      id: "task-3",
      title: "File the invoice there",
      status: "cancelled",
      deviceId: "875ece86-3e09-4c54-a108-15fafad9b31b",
    });
    const copy = join(crewmateSessionsDir(w.paths, "task-3"), "s1.jsonl");
    for (const [task, file] of [
      ["task-3", copy],
      ["task-1", w.piFile],
    ] as const) {
      const turn = w.piTurn("call-1", await w.crewReads(task));
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, turn.slice(0, turn.indexOf("by Nov 4")));
    }
    w.clock.now += 31 * DAY;
    await w.saved.sweep();
    expect(readFileSync(copy, "utf8")).not.toContain("Payment is due");
    expect(readFileSync(copy, "utf8")).toContain(NOTE);
    expect(readFileSync(w.piFile, "utf8")).toContain("Payment is due");
  });

  it("keep what a crewmate wrote after the pass read its conversation, and still replace what is due", async () => {
    const w = await world();
    w.append(w.piFile, w.piTurn("call-1", await w.crewReads("task-1")));
    w.clock.now += 31 * DAY;
    const later = w.piTurn("call-2", "exit 0\nInvoice 2214 is filed under October.");
    w.lettingGo.push(() => w.append(w.piFile, later));
    await w.saved.sweep();
    const text = readFileSync(w.piFile, "utf8");
    expect(text).not.toContain("Payment is due by Nov 4");
    expect(text.trimEnd().endsWith(later)).toBe(true);
    expect(w.released).toEqual(["task-1"]);
  });

  it("go now on the captain's delete, from every conversation and rule run, Claude's own files and the app's copy alike", async () => {
    const w = await world();
    // A crewmate on Pi read Lena's message today, and one read before the fence existed.
    w.append(w.piFile, w.piTurn("call-1", await w.crewReads("task-1")));
    const id = w.google.deliver(LENA);
    w.append(w.piFile, w.piTurn("call-0", JSON.stringify({ id, subject: LENA.subject })));

    // A crewmate on Claude read it; the client spilled the long output beside its transcript.
    const answer = await w.crewReads("task-2");
    const transcript = join(
      w.claudeConfigDir,
      "projects",
      encodeClaudeProjectDir(w.claudeWork),
      `${SESSION}.jsonl`,
    );
    const spilled = join(dirname(transcript), SESSION, "tool-results", "toolu_01.txt");
    w.append(spilled, answer);
    w.append(
      transcript,
      JSON.stringify({
        type: "user",
        message: {
          role: "user",
          content: [
            {
              tool_use_id: "toolu_01",
              type: "tool_result",
              content: `Output too large. Preview:\n${answer.slice(0, 600)}`,
              is_error: false,
            },
          ],
        },
        uuid: "20a0d61d-9631-49d0-aff2-69f6f2579bd7",
        timestamp: new Date(w.clock.now).toISOString(),
        sessionId: SESSION,
      }),
    );
    const copies = new SessionRecordStore(crewmateSessionsDir(w.paths, "task-2"));
    expect(await copies.mirror(SESSION, transcript)).toMatchObject({ kind: "copied" });

    const rule = createScheduleTools({
      create: (spec, prompt, extra) =>
        w.scheduler.create(spec, prompt, true, extra.name, undefined, { draft: extra.draft }),
      cancel: async () => true,
    }).find((tool) => tool.name === "schedule_prompt");
    await rule?.run({ on_event: "google/message_received", prompt: "Tell me: {{events}}" });
    // The scheduler ticks each minute and a rule looks once every `every` ticks.
    const tick = async () => {
      for (let minute = 0; minute < GMAIL_MESSAGE_EVENT.every; minute += 1) {
        w.clock.now += 60_000;
        w.scheduler.tick(w.clock.now);
        await w.scheduler.settled();
      }
    };
    await tick();
    const lena = w.google.deliver(LENA);
    // A look counts mail a minute old, which Gmail's search holds.
    await tick();
    await tick();
    const [saved] = w.store.list();
    if (!saved) throw new Error("No saved rule");
    const [run] = w.scheduler.history(saved.id);
    // The rule hears which conversation got mail, in words fenced as Google's.
    const told = `New mail in Gmail conversation ${w.google.mail.get(lena)?.threadId}`;
    expect(run?.events?.[0]?.summary).toContain(told);
    // A run the first mate handled keeps its closing words, which may quote the event.
    const [earlier] = w.store.waiting(saved.id);
    if (!earlier) throw new Error("No waiting run");
    w.store.settle(earlier.id, {
      delivery: "handled",
      at: w.clock.now,
      tasks: [],
      cards: [],
      found: `New mail: ${run?.events?.[0]?.summary}`,
    });
    const [delivered] = w.inbox.allFor(FIRSTMATE_RECIPIENT);
    expect(delivered && renderWake(delivered)).toContain(told);

    const seat = (
      await w.service.call({ kind: "firstmate" }, "Google", "read_message", { id }, CALL_REASON)
    ).text;
    const firstmateFile = join(w.paths.firstmateSessionsDir, "2026-09-20T16-09-00-000Z_9c1d.jsonl");
    w.append(firstmateFile, w.piTurn("call-7", seat));

    expect(await w.saved.deleteNow()).toEqual({ conversations: 3, waiting: 0 });

    for (const file of [w.piFile, transcript, spilled, firstmateFile]) {
      const text = readFileSync(file, "utf8");
      expect(text).toContain(NOTE);
      expect(text).not.toContain(LENA.subject);
    }
    // The app's copy was cleaned the same way, so it still extends the client's file.
    const copy = readFileSync(copies.transcriptPath(SESSION), "utf8");
    expect(copy).toBe(readFileSync(transcript, "utf8"));
    expect(await copies.mirror(SESSION, transcript)).toMatchObject({ kind: "copied" });
    const [after] = w.scheduler.history(saved.id);
    expect(after?.events?.[0]).toMatchObject({ id: run?.events?.[0]?.id });
    expect(after?.events?.[0]?.summary).toBe(NOTE);
    expect(after?.prompt).not.toContain(told);
    expect(after?.found).toBe(`New mail: ${NOTE}`);
    expect(w.store.carried(saved.id)).toEqual(new Set([run?.events?.[0]?.id]));
    // Its message, still waiting for the first mate's next turn, carries the note too.
    const [waiting] = w.inbox.allFor(FIRSTMATE_RECIPIENT);
    if (!waiting) throw new Error("The rule's delivery is not waiting");
    expect(renderWake(waiting)).toContain(NOTE);
    expect(renderWake(waiting)).not.toContain(told);
    expect(w.reads.due(w.clock.now)).toEqual([]);
  });

  // INF-7012's approved plan, piece 1: "Removing the row deletes the kept
  // Google content (clause 2(d))".
  // INF-17560: "a conversation already cleaned is neither let go of, written again nor counted".
  it("leave a conversation the last delete cleaned open, unwritten and uncounted when the captain deletes again", async () => {
    const w = await world();
    w.append(w.piFile, w.piTurn("call-1", await w.crewReads("task-1")));
    expect((await w.saved.deleteNow()).conversations).toBe(1);
    const cleaned = readFileSync(w.piFile, "utf8");
    const { ino } = statSync(w.piFile);
    expect(cleaned).toContain(NOTE);

    expect(await w.saved.deleteNow()).toEqual({ conversations: 0, waiting: 0 });
    expect(w.released).toEqual(["task-1"]);
    expect(readFileSync(w.piFile, "utf8")).toBe(cleaned);
    expect(statSync(w.piFile).ino).toBe(ino);

    // Words read since still go.
    w.append(w.piFile, w.piTurn("call-2", await w.crewReads("task-1")));
    expect((await w.saved.deleteNow()).conversations).toBe(1);
    expect(readFileSync(w.piFile, "utf8")).not.toContain("Lena");
  });

  it("go when the captain removes Google, as the captain's delete does", async () => {
    const w = await world();
    const path = await w.crewSaves("task-1", randomBytes(1_024));
    w.append(w.piFile, w.piTurn("call-1", await w.crewReads("task-1")));
    expect(w.deleting()).toBeUndefined();

    await w.service.remove("google");
    expect(await w.deleting()).toEqual({ conversations: 1, waiting: 0 });
    const text = readFileSync(w.piFile, "utf8");
    expect(text).toContain(NOTE);
    expect(text).not.toContain(LENA.subject);
    expect(existsSync(path)).toBe(false);
  });

  // The captain's answer on the X review (INF-14497): "Removing a service
  // deletes only that service's words".
  it("keep another service's words when the captain removes Google, and go once that service's own row is removed", async () => {
    const w = await world();
    w.append(w.piFile, w.piTurn("call-1", await w.crewReads("task-1")));
    const post = "Shipping the invoice tool on Friday, thanks @lena_ortiz";
    w.append(
      w.piFile,
      w.piTurn(
        "call-2",
        fencedAnswer(post, { label: X_DATA_FENCE, value: "5be1f0a2c3d4e5f6", at: w.clock.now }),
        "infinitary-integrations-axi call X search_posts_all",
      ),
    );
    w.reads.note("task-1", w.clock.now, GOOGLE_DATA_FENCE);

    await w.service.remove("google");
    await w.deleting();
    const text = readFileSync(w.piFile, "utf8");
    expect(text).not.toContain(LENA.subject);
    expect(text).toContain(post);
    expect(text).not.toContain(outsideDataDeletedNote(X_CONTENT));

    // Removing an X row deletes X's kind alone, which a note then replaces.
    await w.saved.deleteNow(X_DATA_FENCE);
    const after = readFileSync(w.piFile, "utf8");
    expect(after).not.toContain(post);
    expect(after).toContain(outsideDataDeletedNote(X_CONTENT));
  });

  // The captain on the X change (INF-14497): "i thought we made a decision to
  // separate google and X there" - each kind's delete row deletes its own words.
  it("delete only X's words on X's own delete, leaving Google's, and only Google's on Google's", async () => {
    const w = await world();
    w.append(w.piFile, w.piTurn("call-1", await w.crewReads("task-1")));
    const post = "Shipping the invoice tool on Friday, thanks @lena_ortiz";
    w.append(
      w.piFile,
      w.piTurn(
        "call-2",
        fencedAnswer(post, { label: X_DATA_FENCE, value: "5be1f0a2c3d4e5f6", at: w.clock.now }),
        "infinitary-integrations-axi call X search_posts_all",
      ),
    );
    w.reads.note("task-1", w.clock.now, GOOGLE_DATA_FENCE);

    expect(await w.saved.deleteNow(X_DATA_FENCE)).toEqual({ conversations: 1, waiting: 0 });
    const afterX = readFileSync(w.piFile, "utf8");
    expect(afterX).not.toContain(post);
    expect(afterX).toContain(outsideDataDeletedNote(X_CONTENT));
    expect(afterX).toContain(LENA.subject);
    expect(afterX).not.toContain(NOTE);

    expect(await w.saved.deleteNow(GOOGLE_DATA_FENCE)).toEqual({ conversations: 1, waiting: 0 });
    const afterGoogle = readFileSync(w.piFile, "utf8");
    expect(afterGoogle).not.toContain(LENA.subject);
    expect(afterGoogle).toContain(NOTE);
  });

  it("follow a delete into a conversation that was working when the captain asked", async () => {
    const w = await world();
    const seat = await w.service.call(
      { kind: "firstmate" },
      "Google",
      "read_message",
      {
        id: w.google.deliver(LENA),
      },
      CALL_REASON,
    );
    const firstmateFile = join(w.paths.firstmateSessionsDir, "2026-09-20T16-09-00-000Z_9c1d.jsonl");
    w.append(firstmateFile, w.piTurn("call-7", seat.text));
    w.busy.add(FIRSTMATE_READER);
    w.clock.now += 60_000;

    expect(await w.saved.deleteNow()).toEqual({ conversations: 0, waiting: 1 });
    expect(readFileSync(firstmateFile, "utf8")).toContain(LENA.subject);

    // The turn ends; the next minute's sweep cleans it, though the words are a day old.
    w.busy.delete(FIRSTMATE_READER);
    w.clock.now += 60_000;
    await w.saved.sweep();
    expect(readFileSync(firstmateFile, "utf8")).not.toContain(LENA.subject);
    expect(readFileSync(firstmateFile, "utf8")).toContain(NOTE);
  });

  it("scopes provider-removal deletion to that provider's label without erasing another provider's saved data, files, panels, or pre-aged read hours", async () => {
    const w = await world();
    // Wire both Google and Bank kept labels in a SavedOutsideData instance with a panels spy.
    const bankNote = outsideDataDeletedNote(BANK_DATA_KEPT.what);
    const panelSweeps: Array<Map<string, number>> = [];
    let panelDeleteAllCount = 0;
    const savedBoth = new SavedOutsideData({
      paths: w.paths,
      reads: w.reads,
      kept: () => [
        { label: "google-data", ...GOOGLE_DATA_KEPT },
        { label: BANK_DATA_FENCE, ...BANK_DATA_KEPT },
      ],
      legacy: () => [],
      tasks: () => w.tasks.list(),
      task: (id) => w.tasks.get(id),
      openTasks: () => w.tasks.liveOrClosedSinceIds(Number.POSITIVE_INFINITY),
      places: outsidePlaces({
        panels: {
          sweep: (due) => {
            panelSweeps.push(new Map(due.kinds.map((kind) => [kind.label, kind.until])));
            return Promise.resolve();
          },
          delete: (due, every) => {
            if (every) panelDeleteAllCount += 1;
            else panelSweeps.push(new Map(due.kinds.map((kind) => [kind.label, kind.until])));
            return Promise.resolve(new Set<string>());
          },
        },
      }),
      conversations: {
        busy: () => false,
        held: () => false,
        release: async () => true,
      },
      claudeConfigDirs: () => [],
      firstmateClaudeSessions: () => [],
      placed: async () => "gone",
      left: async () => undefined,
      now: () => w.clock.now,
      log: () => {},
    });

    const googleFile = await w.crewSaves("task-1", randomBytes(1_024));
    const googleAnswer = await w.crewReads("task-1");
    w.append(w.piFile, w.piTurn("call-google", googleAnswer));

    // Advance 31 days so Google's read hour and hand-over file are already pre-aged (due).
    w.clock.now += 31 * DAY;

    const bankAnswer = fencedAnswer(JSON.stringify({ bank: "Rabobank", balance: "1234.56 EUR" }), {
      label: BANK_DATA_FENCE,
      value: "deadbeef01234567",
      at: w.clock.now,
    });
    w.reads.note("task-1", w.clock.now, BANK_DATA_FENCE);
    w.append(w.piFile, w.piTurn("call-bank", bankAnswer));

    // Scoped delete of bank-data scrubs bank content without touching shared panel stores,
    // while keeping Google's pre-aged conversation content, hand-over file, and due read hour intact.
    await savedBoth.deleteNow(BANK_DATA_FENCE);
    expect(panelSweeps).toHaveLength(0);
    expect(panelDeleteAllCount).toBe(0);
    expect(existsSync(googleFile)).toBe(true);
    expect(w.reads.filesOf("task-1")).toHaveLength(1);
    const afterBankDelete = readFileSync(w.piFile, "utf8");
    expect(afterBankDelete).toContain(bankNote);
    expect(afterBankDelete).not.toContain("1234.56 EUR");
    expect(afterBankDelete).toContain(LENA.subject);
    expect(w.reads.due(w.clock.now)).toContain("task-1");

    // A normal sweep now cleans the pre-aged Google content and hand-over file,
    // passes ONLY age-based cutoffs (never the scoped Remove timestamp) to shared panels,
    // and global deleteNow() clears shared panel stores whole.
    await savedBoth.sweep();
    expect(panelSweeps).toHaveLength(1);
    expect(panelSweeps[0]?.get(BANK_DATA_FENCE)).toBe(w.clock.now - BANK_DATA_KEPT.days * DAY);
    expect(existsSync(googleFile)).toBe(false);
    expect(w.reads.filesOf("task-1")).toEqual([]);
    const afterSweep = readFileSync(w.piFile, "utf8");
    expect(afterSweep).toContain(NOTE);
    expect(afterSweep).not.toContain(LENA.subject);
    await savedBoth.deleteNow();
    expect(panelDeleteAllCount).toBe(1);
  });

  // INF-17642: "a retry for a busy conversation reads only what is due". A
  // first mate's record runs to gigabytes, and each minute's retry read all of it.
  it("read only what is due once the turn that held a conversation off the last sweep ended", async () => {
    const w = await world();
    const read = await w.service.call(
      { kind: "firstmate" },
      "Google",
      "read_message",
      { id: w.google.deliver(LENA) },
      CALL_REASON,
    );
    const due = join(w.paths.firstmateSessionsDir, "2026-09-20T16-09-00-000Z_9c1d.jsonl");
    const clear = join(w.paths.firstmateSessionsDir, "2026-09-21T10-30-00-000Z_4b7e.jsonl");
    w.append(due, w.piTurn("call-1", read.text));
    w.append(clear, w.piTurn("call-2", "Invoices/October/2214.pdf", "ls Invoices/October"));
    // Only words due in the live conversation's own file make a sweep wait for its turn.
    w.firstmate.sessionFile = due;
    /** Which of the two a sweep read. */
    const readBySweep = async () => {
      const calls = [open, readFile].map((call) => vi.mocked(call));
      for (const call of calls) call.mockClear();
      await w.saved.sweep();
      const paths = new Set(calls.flatMap((call) => call.mock.calls.map(([path]) => String(path))));
      return [due, clear].filter((file) => paths.has(file));
    };

    w.clock.now += 31 * DAY;
    w.holding.add(FIRSTMATE_READER);
    expect(await readBySweep()).toEqual([due, clear]);
    expect(readFileSync(due, "utf8")).toContain(LENA.subject);

    w.holding.delete(FIRSTMATE_READER);
    w.clock.now += 60_000;
    expect(await readBySweep()).toEqual([due]);
    expect(readFileSync(due, "utf8")).not.toContain(LENA.subject);
    expect(readFileSync(due, "utf8")).toContain(NOTE);
  });

  it("scrubs a first mate transcript in another login’s project folder", async () => {
    const w = await world({ logins: 2 });
    const read = await w.service.call(
      { kind: "firstmate" },
      "Google",
      "read_message",
      { id: w.google.deliver(LENA) },
      CALL_REASON,
    );
    const firstmateSession = "0000003c-1ae0-4fc3-b4e1-3c8a17807411";
    w.firstmateClaudeSessions.push(firstmateSession);
    const transcript = join(
      w.claudeConfigDirs[1] ?? "",
      "projects",
      encodeClaudeProjectDir(join(w.root, "worktrees", "000004d2")),
      `${firstmateSession}.jsonl`,
    );
    w.append(
      transcript,
      JSON.stringify({
        type: "user",
        message: {
          role: "user",
          content: [
            { tool_use_id: "toolu_01", type: "tool_result", content: read.text, is_error: false },
          ],
        },
        uuid: "20a0d61d-9631-49d0-aff2-69f6f2579bd7",
        timestamp: new Date(w.clock.now).toISOString(),
        sessionId: firstmateSession,
      }),
    );

    w.clock.now += 31 * DAY;
    await w.saved.sweep();
    expect(readFileSync(transcript, "utf8")).not.toContain(LENA.subject);
    expect(readFileSync(transcript, "utf8")).toContain(NOTE);
  });

  // INF-18587's approved plan: "A passage of outside words goes whole and copies keep the 30-day rule."
  it("go from the cut copy a late first mate turn went on in, in the client's file and the app's", async () => {
    const w = await world();
    const reads = async (mail: typeof LENA) =>
      (
        await w.service.call(
          { kind: "firstmate" },
          "Google",
          "read_message",
          { id: w.google.deliver(mail) },
          CALL_REASON,
        )
      ).text;
    const short = await reads(LENA);
    const secret = "The studio's gate code is on the last page.";
    const long = await reads({ ...LENA, text: `${secret}\n`.repeat(200) });
    expect(short.length).toBeLessThan(2_000);
    const from = "1c2d3e4f-1ae0-4fc3-b4e1-3c8a17807411";
    const to = "9a8b7c6d-1ae0-4fc3-b4e1-3c8a17807411";
    const project = join(
      w.claudeConfigDir,
      "projects",
      encodeClaudeProjectDir(w.paths.firstmateHomeDir),
    );
    const line = (id: string, content: unknown) =>
      w.append(
        join(project, `${from}.jsonl`),
        JSON.stringify({
          type: "user",
          message: { role: "user", content },
          uuid: id,
          timestamp: new Date(w.clock.now).toISOString(),
          sessionId: from,
        }),
      );
    for (let turn = 1; turn <= 5; turn += 1) {
      const state = `[fm-op] context (not the user)\n${"crew row ".repeat(9_000)}`;
      line(`turn-${turn}`, frameServedInput([{ kind: "context", body: state }]).text);
      const answers = turn === 1 ? [short, long] : ["Idle."];
      for (const [at, content] of answers.entries())
        line(`turn-${turn}-${at}`, [
          { type: "tool_result", tool_use_id: `toolu_${turn}${at}`, content },
        ]);
    }
    const store = new SessionRecordStore(w.paths.firstmateClaudeDir);
    const record = new ClaudeSessionRecord(
      store,
      new ClaudeTranscriptLookup(w.claudeConfigDir, w.paths.firstmateHomeDir),
      { now: () => w.clock.now, register: () => () => {} },
      () => {},
    );
    expect(await record.cut(from, to, async () => true)).toBe(true);
    await store.flushed();
    const copies = [join(project, `${to}.jsonl`), store.transcriptPath(to)];
    const saved = () => copies.map((file) => readFileSync(file, "utf8"));
    for (const text of saved()) {
      expect(text).toContain(LENA.subject);
      expect(text).not.toContain(secret);
    }

    w.clock.now += 29 * DAY;
    await w.saved.sweep();
    for (const text of saved()) expect(text).toContain(LENA.subject);
    w.clock.now += 2 * DAY;
    await w.saved.sweep();
    for (const text of saved()) {
      expect(text).not.toContain(LENA.subject);
      expect(text).toContain(NOTE);
    }
  });

  // INF-16246: on alpha 0.8.20-alpha.235 the pass held the main thread 7
  // times, up to 835 ms, writing whole due files with synchronous calls in
  // the stretch that never yields. What such a write costs grows with the
  // file and the disk, so this counts the pass's synchronous writes instead
  // of timing them. The conversation's last lines are written as the pass
  // lets it go, so the pass reads it again after letting go.
  it("write a long first mate conversation again with no synchronous write of its words", async () => {
    const w = await world();
    const firstmateFile = join(w.paths.firstmateSessionsDir, "2026-09-20T16-09-00-000Z_9c1d.jsonl");
    const old = await w.service.call(
      { kind: "firstmate" },
      "Google",
      "read_message",
      { id: w.google.deliver(LENA) },
      CALL_REASON,
    );
    w.clock.now += 25 * DAY;
    const thread = `${LENA.text}\n\n${"> On Oct 2, Ada wrote: the shoot list and call sheet follow.\n".repeat(500)}`;
    const recent = await w.service.call(
      { kind: "firstmate" },
      "Google",
      "read_message",
      { id: w.google.deliver({ ...LENA, text: thread }) },
      CALL_REASON,
    );
    const lines = [w.piTurn("call-0", old.text)];
    const answers = 200;
    for (let call = 1; call <= answers; call += 1)
      lines.push(w.piTurn(`call-${call}`, recent.text));
    mkdirSync(dirname(firstmateFile), { recursive: true });
    writeFileSync(firstmateFile, `${lines.join("\n")}\n`);
    const closing = w.piTurn(
      "call-9999",
      "exit 0\nInvoices/October/2214.pdf",
      "ls Invoices/October",
    );
    w.lettingGo.push(() => appendFile(firstmateFile, `${closing}\n`));
    w.firstmate.sessionFile = firstmateFile;

    w.clock.now += 6 * DAY;
    const writes = [writeFileSync, appendFileSync, copyFileSync].map((call) => vi.mocked(call));
    for (const write of writes) write.mockClear();
    await w.saved.sweep();
    const written = writes.flatMap((write) =>
      write.mock.calls
        .map(([path]) => String(path))
        .filter((path) => path.startsWith(firstmateFile)),
    );

    const text = readFileSync(firstmateFile, "utf8");
    expect(text.split(NOTE)).toHaveLength(2);
    // Each recent answer keeps its own, as many times as Gmail's answer holds it.
    const perAnswer = recent.text.split("Payment is due by Nov 4").length - 1;
    expect(text.split("Payment is due by Nov 4")).toHaveLength(answers * perAnswer + 1);
    expect(text.trimEnd().endsWith(closing)).toBe(true);
    expect(written).toEqual([]);
  }, 60_000);

  // INF-16246: the pass writes each replacement beside its file, letting the
  // app's other work run, before the stretch that checks and renames. Its
  // rules, from that ask and docs/task-retention.md ("A conversation in a
  // turn is never rewritten under its writer"; "keeping every other line"):
  // 1. while a turn holds a conversation, the pass changes none of its files;
  // 2. a line written to a conversation's file at any moment of a pass is still there after it;
  // 3. words due when a pass starts are gone after it, or after the next sweep with nothing in the way.
  // A bounded check: a turn opening, a line written, or both, in either of
  // the conversation's two files, at each main-thread turn the pass takes.
  it("never write over a turn or a line that comes at any moment of the pass, and still replace what is due", async () => {
    const w = await world();
    const answer = await w.crewReads("task-1");
    const earlier = join(
      crewmateSessionsDir(w.paths, "task-1"),
      "2026-09-18T09-12-00-000Z_7d2e41aa.jsonl",
    );
    const files = [w.piFile, earlier];
    const comings = ["a turn opens", "a line is written", "a turn opens and writes a line"];
    let cases = 0;
    for (const coming of comings)
      for (const target of files)
        for (let at = 0; ; at += 1) {
          const name = `${coming} in ${target === earlier ? "the earlier record" : "the record"} at turn ${at}`;
          for (const [call, file] of files.entries()) {
            mkdirSync(dirname(file), { recursive: true });
            writeFileSync(file, `${w.piTurn(`call-${call}`, answer)}\n`);
          }
          w.clock.now += 60_000;
          const opens = coming !== "a line is written";
          const writes = coming !== "a turn opens";
          const line = w.piTurn(
            `call-${100 + at}`,
            "exit 0\nInvoices/October/2214.pdf",
            "ls Invoices/October",
          );
          const seen: { came: boolean; held?: string[] } = { came: false };
          let turn = 0;
          const tick = () => {
            if (turn < at) {
              turn += 1;
              next = setImmediate(tick);
              return;
            }
            seen.came = true;
            if (writes) w.append(target, line);
            if (opens) {
              w.holding.add("task-1");
              seen.held = files.map((file) => readFileSync(file, "utf8"));
            }
          };
          let next = setImmediate(tick);
          await w.saved.deleteNow();
          clearImmediate(next);
          const after = files.map((file) => readFileSync(file, "utf8"));
          if (seen.held) expect(after, `rule 1: ${name}`).toEqual(seen.held);
          w.holding.delete("task-1");
          await w.saved.sweep();
          for (const file of files) {
            const text = readFileSync(file, "utf8");
            const wrote = seen.came && writes && file === target;
            expect(text, `rule 3: ${name}`).not.toContain("Payment is due by Nov 4");
            expect(text, `rule 3: ${name}`).toContain(NOTE);
            // A turn is two lines, the call and its result.
            expect(text.trimEnd().split("\n"), `rule 2: ${name}`).toHaveLength(wrote ? 4 : 2);
            if (wrote) expect(text.trimEnd().endsWith(line), `rule 2: ${name}`).toBe(true);
          }
          cases += 1;
          if (!seen.came) break;
        }
    // The pass takes several turns, so each coming lands at several of its moments.
    expect(cases).toBeGreaterThan(comings.length * files.length * 4);
  }, 60_000);

  // INF-16813's approved plan, part 2: the sweep let go of the first mate's
  // conversation whenever any of its saved conversations held words past
  // their days, so each hour a month-old read came due its next turn opened
  // the conversation again and read the whole context again. "Release only
  // when the live conversation's own file needs the rewrite."
  it("rewrite an earlier first mate conversation without letting go of the live one", async () => {
    const w = await world();
    const old = await w.service.call(
      { kind: "firstmate" },
      "Google",
      "read_message",
      { id: w.google.deliver(LENA) },
      CALL_REASON,
    );
    const earlierFile = join(w.paths.firstmateSessionsDir, "2026-09-20T16-09-00-000Z_9c1d.jsonl");
    w.append(earlierFile, w.piTurn("call-1", old.text));
    w.clock.now += 20 * DAY;
    const recent = await w.service.call(
      { kind: "firstmate" },
      "Google",
      "read_message",
      { id: w.google.deliver(LENA) },
      CALL_REASON,
    );
    const liveFile = join(w.paths.firstmateSessionsDir, "2026-10-10T08-30-00-000Z_4e7a.jsonl");
    w.append(liveFile, w.piTurn("call-2", recent.text));
    w.firstmate.sessionFile = liveFile;
    // A live Claude session of the first mate's, whose own transcript holds nothing due.
    const liveSession = "7a1f03c2-1ae0-4fc3-b4e1-3c8a17807411";
    w.firstmateClaudeSessions.push(liveSession);
    const liveTranscript = join(
      w.claudeConfigDir,
      "projects",
      encodeClaudeProjectDir(join(w.root, "worktrees", "000004d2")),
      `${liveSession}.jsonl`,
    );
    w.append(liveTranscript, JSON.stringify({ type: "user", sessionId: liveSession }));
    const live = [liveFile, liveTranscript].map((file) => readFileSync(file, "utf8"));
    // The seat holds its session open between turns, as the live first mate does.
    w.holding.add(FIRSTMATE_READER);

    w.clock.now += 11 * DAY;
    await w.saved.sweep();

    expect(readFileSync(earlierFile, "utf8")).toContain(NOTE);
    expect(readFileSync(earlierFile, "utf8")).not.toContain(LENA.subject);
    expect([liveFile, liveTranscript].map((file) => readFileSync(file, "utf8"))).toEqual(live);
    expect(w.released).toEqual([]);
    expect(w.logged).toEqual([
      `[outside-data] ${FIRSTMATE_READER}: rewrote 1 earlier conversation files and kept its conversation open`,
    ]);
  });

  it("let go of the first mate's live conversation when its own transcript holds words past their days, and log it", async () => {
    const w = await world();
    const read = await w.service.call(
      { kind: "firstmate" },
      "Google",
      "read_message",
      { id: w.google.deliver(LENA) },
      CALL_REASON,
    );
    const liveSession = "7a1f03c2-1ae0-4fc3-b4e1-3c8a17807411";
    w.firstmateClaudeSessions.push(liveSession);
    const liveTranscript = join(
      w.claudeConfigDir,
      "projects",
      encodeClaudeProjectDir(join(w.root, "worktrees", "000004d2")),
      `${liveSession}.jsonl`,
    );
    w.append(
      liveTranscript,
      JSON.stringify({
        type: "user",
        message: {
          role: "user",
          content: [
            { tool_use_id: "toolu_01", type: "tool_result", content: read.text, is_error: false },
          ],
        },
        uuid: "20a0d61d-9631-49d0-aff2-69f6f2579bd7",
        timestamp: new Date(w.clock.now).toISOString(),
        sessionId: liveSession,
      }),
    );

    w.clock.now += 31 * DAY;
    await w.saved.sweep();

    expect(readFileSync(liveTranscript, "utf8")).toContain(NOTE);
    expect(readFileSync(liveTranscript, "utf8")).not.toContain(LENA.subject);
    expect(w.released).toEqual([FIRSTMATE_READER]);
    expect(w.logged).toEqual([
      `[outside-data] ${FIRSTMATE_READER}: let go of its conversation to rewrite 1 of its files (1 due)`,
    ]);
  });

  it("leave every first mate file as it was when a turn opens the live conversation before the pass renames", async () => {
    const w = await world();
    const read = await w.service.call(
      { kind: "firstmate" },
      "Google",
      "read_message",
      { id: w.google.deliver(LENA) },
      CALL_REASON,
    );
    const earlierFile = join(w.paths.firstmateSessionsDir, "2026-09-20T16-09-00-000Z_9c1d.jsonl");
    const liveFile = join(w.paths.firstmateSessionsDir, "2026-09-20T16-30-00-000Z_4e7a.jsonl");
    w.append(earlierFile, w.piTurn("call-1", read.text));
    w.append(liveFile, w.piTurn("call-2", read.text));
    w.firstmate.sessionFile = liveFile;
    const before = [earlierFile, liveFile].map((file) => readFileSync(file, "utf8"));
    // A turn opens the conversation as the pass lets go of it, before any file is renamed.
    w.lettingGo.push(() => {
      w.holding.add(FIRSTMATE_READER);
    });

    w.clock.now += 31 * DAY;
    await w.saved.sweep();

    expect(w.released).toEqual([FIRSTMATE_READER]);
    expect([earlierFile, liveFile].map((file) => readFileSync(file, "utf8"))).toEqual(before);
    expect(w.reads.due(w.clock.now)).toContain(FIRSTMATE_READER);
  });

  // INF-14728: a busy first mate is visited again each minute, so the pass
  // asks whether its conversation is working before it lists anything.
  it("list no Claude login folder for a conversation still working", async () => {
    const w = await world();
    await w.service.call(
      { kind: "firstmate" },
      "Google",
      "read_message",
      { id: w.google.deliver(LENA) },
      CALL_REASON,
    );
    w.busy.add(FIRSTMATE_READER);
    w.clock.now += 31 * DAY;
    await w.saved.sweep();

    expect(w.listings.count).toBe(0);
    expect(w.reads.due(w.clock.now)).toContain(FIRSTMATE_READER);
  });

  // INF-17915: "Google or X content past its days, or deleted by the person,
  // also goes from the long command output and long answers saved in live
  // places", and "Delete only expired or deleted passages, never the text
  // around them". Each file here is written by the app's own writer of it, but
  // the Claude client's, which stands as the client leaves one.
  describe("in the outputs saved apart from a conversation", () => {
    const PLACES = [
      "a long command's output in overflow/",
      "a long tool answer in temp/answers/",
      "a Claude client's background command output",
      "that output in working files kept longer than a week",
    ] as const;
    const BEFORE = "Building the October invoices.";
    const AFTER = "42 invoices built.";

    /** One such output, holding what `task-2` just read between a build's own lines. */
    async function saveOutput(
      w: Awaited<ReturnType<typeof world>>,
      place: (typeof PLACES)[number],
    ) {
      const printed = `${BEFORE}\n${await w.crewReads("task-2")}\n${AFTER}\n`;
      const temp = crewmateTempDir(w.paths, "task-2");
      if (place === PLACES[0]) {
        initOverflowDir(w.paths.overflowDir);
        const file = overflowFilePath(JOB_OUTPUT_TAG, "3f9a1c07");
        appendOverflow(file, printed);
        return file;
      }
      if (place === PLACES[1]) {
        // Longer than a tool answer goes whole, as a saved report's page can be.
        const long = `${printed}${"The invoice table goes on. ".repeat(2_000)}`;
        const [tool] = serveAnswerFiles(
          [
            {
              name: "tasks",
              label: "Tasks",
              description: "",
              parameters: Type.Object({}),
              run: async () => ({ text: long }),
            },
          ],
          temp,
        );
        await tool?.run({});
        const dir = join(temp, "answers");
        return join(dir, readdirSync(dir)[0] ?? "missing");
      }
      const output = join("claude-501", "-worktrees-task-2", SESSION, "tasks", "b7k2x9qpd.output");
      w.append(join(temp, output), printed.trimEnd());
      if (place === PLACES[2]) return join(temp, output);
      const kept = new KeptFilesStore(
        w.paths.keptFilesDir,
        w.paths.worktreeTrashDir,
        async () => [],
      );
      const closedAt = w.clock.now;
      await kept.keepTemp("task-2", temp, {
        key: "INV-2",
        title: "File the invoice",
        closedAt,
        at: closedAt,
        until: closedAt + 365 * DAY,
      });
      return join(w.paths.keptFilesDir, "INV-2", "temp", output);
    }

    beforeEach(() => {
      wider.on = true;
    });

    // Intent: INA-804, 1 January 2027: while the wider deletion is held, every file the previous
    // version left alone stays as it is.
    it.each(PLACES)("stay in %s while the wider deletion is off", async (place) => {
      wider.on = false;
      const w = await world();
      const file = await saveOutput(w, place);
      const saved = readFileSync(file, "utf8");
      expect(saved).toContain("Payment is due by Nov 4");
      w.clock.now += 31 * DAY;
      await w.saved.sweep();
      expect(readFileSync(file, "utf8")).toBe(saved);
      await w.saved.deleteNow();
      expect(readFileSync(file, "utf8")).toBe(saved);
    });

    it.each(PLACES)(
      "go 30 days after they were read from %s, and nothing around them",
      async (place) => {
        const w = await world();
        const file = await saveOutput(w, place);
        const saved = readFileSync(file, "utf8");
        expect(saved).toContain("Payment is due by Nov 4");

        w.clock.now += 29 * DAY;
        await w.saved.sweep();
        expect(readFileSync(file, "utf8")).toBe(saved);

        w.clock.now += 1 * DAY + 2 * 60 * 60 * 1000;
        await w.saved.sweep();
        expect(readFileSync(file, "utf8")).toContain(`${BEFORE}\n${NOTE}\n${AFTER}`);
        expect(readFileSync(file, "utf8")).not.toContain("Lena");
      },
    );

    // The first mate: "a running command may still write them. Wait until the
    // task has no turn and no background work."
    it("wait in overflow/ for the command that still writes the file, and go once it ends", async () => {
      const w = await world();
      const file = await saveOutput(w, PLACES[0]);
      const saved = readFileSync(file, "utf8");
      w.running.push({ text: AFTER, file });
      await w.saved.deleteNow();
      expect(readFileSync(file, "utf8")).toBe(saved);

      w.running.length = 0;
      w.clock.now += 60 * 1000;
      await w.saved.sweep();
      expect(readFileSync(file, "utf8")).toBe(`${BEFORE}\n${NOTE}\n${AFTER}\n`);
    });

    it("go from overflow/ each at its own 30 days, whenever the file was written", async () => {
      const w = await world();
      const file = await saveOutput(w, PLACES[0]);
      w.clock.now += 10 * DAY;
      appendOverflow(file, `${await w.crewReads("task-2")}\nInvoices sent.\n`);

      w.clock.now += 21 * DAY;
      await w.saved.sweep();
      const [first = "", later = ""] = readFileSync(file, "utf8").split(`${AFTER}\n`);
      expect(first).toBe(`${BEFORE}\n${NOTE}\n`);
      expect(later).toContain("Payment is due by Nov 4");

      // A pass an hour on, by the disk's clock too, so the last one finds a file nothing wrote since.
      const now = Date.now;
      const clock = vi.spyOn(Date, "now").mockImplementation(() => now() + 60 * 60 * 1000);
      cleanup.push(() => clock.mockRestore());
      w.clock.now += 60 * 60 * 1000;
      await w.saved.sweep();
      w.clock.now += 10 * DAY;
      await w.saved.sweep();
      expect(readFileSync(file, "utf8")).toBe(
        `${BEFORE}\n${NOTE}\n${AFTER}\n${NOTE}\nInvoices sent.\n`,
      );
    });

    it("go from outputs saved before the pass read them, once their conversation was settled", async () => {
      const w = await world({ settledBefore: true });
      const file = await saveOutput(w, PLACES[2]);
      w.clock.now += 31 * DAY;
      // The pass before this one replaced the conversation's words and took the task for clean.
      w.reads.settle("task-2", w.clock.now);
      await w.saved.sweep();
      expect(readFileSync(file, "utf8")).toContain(`${BEFORE}\n${NOTE}\n${AFTER}`);
    });

    // INF-17255: kept working files a move set aside come back to the folder
    // Settings lists, where the words above are deleted once past their days.
    it("go from kept working files that came back after their task was settled without them", async () => {
      const w = await world();
      const file = await saveOutput(w, PLACES[3]);
      const aside = join(w.paths.userData, "aside");
      renameSync(w.paths.keptFilesDir, aside);
      w.clock.now += 31 * DAY;
      await w.saved.sweep();
      renameSync(aside, w.paths.keptFilesDir);

      w.saved.readAgain("task-2");
      await w.saved.sweep();
      expect(readFileSync(file, "utf8")).toContain(`${BEFORE}\n${NOTE}\n${AFTER}`);
    });

    it.each(PLACES)("go at once on the captain's delete from %s", async (place) => {
      const w = await world();
      const file = await saveOutput(w, place);
      expect(readFileSync(file, "utf8")).toContain("Payment is due by Nov 4");
      await w.saved.deleteNow();
      expect(readFileSync(file, "utf8")).toContain(`${BEFORE}\n${NOTE}\n${AFTER}`);
      expect(readFileSync(file, "utf8")).not.toContain("Lena");
    });
  });
});
