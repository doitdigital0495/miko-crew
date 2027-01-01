import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { claudeConversation, writeConversation } from "../../../tests/helpers/savedConversation";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { packConversation, readKept } from "../storage/packedSession";
import { readSlimmed } from "../storage/slimmedMarker";
import { PlacedTasks } from "./placedTasks";
import { slimConversationsHere } from "./slimConversationsHere";

/**
 * The ask (INA-792): the limit holds "on every computer", and "never an open
 * or resumable task" loses output.
 */

const SESSION = "b0cd136b-1ae0-4fc3-b4e1-3c8a17807411";
const STATE = { turn: 3, seq: 41, kept: 41 };

describe("a work computer asked to slim the tasks its home slimmed", () => {
  it("slims its copy of a closed one and leaves one that is open here", async () => {
    const tasks = new PlacedTasks(scratchDir("slim-here-"));
    const file = (id: string) => join(tasks.folders(id).sessions, `${SESSION}.jsonl`);
    for (const [id, closed] of [
      ["open0001", false],
      ["closed01", true],
    ] as const) {
      tasks.ensure(id);
      writeConversation(file(id), claudeConversation(SESSION, 20));
      await packConversation(file(id), () => true);
      tasks.writeState(id, { ...STATE, closed });
    }

    await slimConversationsHere(tasks, () => {})([{ tasks: ["open0001", "closed01", "gone0001"] }]);

    // The marker names a file, at size 0, before its slimming starts; the size comes after.
    await vi.waitFor(async () =>
      expect(
        (await readSlimmed(tasks.folders("closed01").sessions))?.files[`${SESSION}.jsonl`],
      ).toBeGreaterThan(0),
    );
    expect(readKept(file("closed01")).toString("utf8")).not.toContain("checked in");
    expect(readKept(file("open0001")).toString("utf8")).toBe(claudeConversation(SESSION, 20));
  });

  it("refuses a task name that is more than one folder name", async () => {
    const order = slimConversationsHere(new PlacedTasks(scratchDir("slim-here-")), () => {});
    await expect(order([{ tasks: ["../firstmate"] }])).rejects.toThrow("Invalid");
  });
});
