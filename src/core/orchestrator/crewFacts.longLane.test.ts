/**
 * A task lane whose oldest due rows, as many as one delivery takes, are all standing notices
 * (`CrewFacts.deliverableRows`; docs/inbox.md, "The honest retry"). SCR-1896: an idle task's lane
 * held 50 policy notices, and no message, nudge or model switch after them ever started a turn.
 * Each case drives public doors of the crew harness and reads the session's prompts and steers.
 */

import { effectiveTaskPolicies } from "@shared/taskPolicies";
import { describe, expect, it, vi } from "vitest";
import {
  endTurn,
  fakeCrewmate,
  fakeCrewTimersEachTest,
  intentOf,
  reboot,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";
import { conversationRestartWake } from "./turnWakes";
import { laneTurnText } from "./wakes";

fakeCrewTimersEachTest();

/** An idle task whose policies changed `changes` times since its last turn, one notice each. */
async function noticed(changes: number) {
  const crewmate = fakeCrewmate();
  const h = setup(crewmate);
  const { taskId } = await h.supervisor.intake.commission({
    title: "Count presses",
    intent: intentOf("make the meter count every press"),
  });
  await tick();
  await endTurn(crewmate, taskId, "The meter counts every press.");
  for (let change = 1; change <= changes; change += 1) {
    const record = h.tasks.get(taskId);
    if (!record) throw new Error("The task was lost");
    const before = effectiveTaskPolicies(record);
    const policies = { rigor: change % 2 ? ("quick" as const) : ("standard" as const) };
    h.tasks.updateFields(taskId, { policies }, "captain");
    h.supervisor.policiesChanged(taskId, policies, before);
  }
  const notices = h.inbox.allFor(taskId);
  expect(notices.map((row) => row.facts?.kind)).toEqual(
    Array(changes).fill("task-policies-changed"),
  );
  return {
    ...h,
    crewmate,
    taskId,
    notices: notices.map((row) => laneTurnText([row])),
    turns: crewmate.promptCalls.length,
  };
}

/** What the session heard, in order: `words` each once, none ahead of the one before it. */
function expectInOrder(heard: string, words: readonly string[]) {
  const places = words.map((each) => heard.indexOf(each));
  expect(places.every((place) => place >= 0)).toBe(true);
  expect(places).toEqual([...places].sort((a, b) => a - b));
  for (const each of words) expect(heard.split(each)).toHaveLength(2);
}

describe("a lane whose first delivery is all standing notices", () => {
  it("starts no turn for the notices alone, and one for the message behind them, in order", async () => {
    const h = await noticed(50);
    await h.supervisor.watch.sweepTaskLane(h.taskId, Date.now());
    expect(h.crewmate.promptCalls).toHaveLength(h.turns);

    await h.supervisor.steer.steerCrewmate(h.taskId, "Count the long presses too.", "firstmate");
    await vi.waitFor(() => expect(h.crewmate.promptCalls).toHaveLength(h.turns + 1));
    await h.supervisor.watch.sweepTaskLane(h.taskId, Date.now());
    expect(h.crewmate.steer).toHaveBeenCalledTimes(1);
    expectInOrder([h.crewmate.promptCalls.at(-1), h.crewmate.steer.mock.calls[0]?.[0]].join("\n"), [
      ...h.notices,
      "Count the long presses too.",
    ]);
    expect(h.inbox.allFor(h.taskId)).toEqual([]);
  });

  it("recovers a lane an earlier version left stuck, whole and in order, once the app starts again", async () => {
    const h = await noticed(120);
    const messages = ["Count the long presses too.", "Are you still there?"];
    for (const message of messages) h.inbox.enqueue(h.taskId, message);
    await h.supervisor.disposeAll();

    const boot = fakeCrewmate();
    const fresh = reboot(
      h,
      vi.fn(async () => boot),
    );
    await fresh.watch.sweepTaskLane(h.taskId, Date.now());
    for (let turn = 1; turn <= 3; turn += 1) {
      await vi.waitFor(() => expect(boot.promptCalls).toHaveLength(turn));
      await endTurn(boot, h.taskId, "Noted.");
    }
    expectInOrder(boot.promptCalls.join("\n"), [...h.notices, ...messages]);
    expect(h.inbox.allFor(h.taskId)).toEqual([]);
    expect(boot.promptCalls).toHaveLength(3);
    await fresh.disposeAll();
  });

  it("takes a message to a task in the backlog, and nothing sent after it", async () => {
    const h = await noticed(50);
    h.supervisor.hostOps.moveToBacklog(h.taskId, {
      actor: "firstmate",
      via: "tool",
      decision: null,
    });
    await tick();
    await h.supervisor.steer.steerCrewmate(h.taskId, "Count the long presses too.", "firstmate");
    h.inbox.enqueue(h.taskId, "A check finished.");
    await vi.waitFor(() => expect(h.crewmate.promptCalls).toHaveLength(h.turns + 1));
    await endTurn(h.crewmate, h.taskId, "Noted.");
    await vi.waitFor(() => expect(h.crewmate.promptCalls).toHaveLength(h.turns + 2));
    await endTurn(h.crewmate, h.taskId, "Counted.");
    expectInOrder(h.crewmate.promptCalls.slice(h.turns).join("\n"), [
      ...h.notices,
      "Count the long presses too.",
    ]);
    expect(h.inbox.allFor(h.taskId).map((row) => row.text)).toEqual(["A check finished."]);
  });

  it("tells a renewed conversation why on its first turn, though the reason was queued last", async () => {
    // Past a second delivery's rows too: the turn's own 50 have left the lane when it looks for the reason.
    const h = await noticed(101);
    h.inbox.enqueue(h.taskId, "Count the long presses too.");
    const restart = h.inbox.enqueue(
      h.taskId,
      conversationRestartWake({
        restart: { from: "/tmp/sessions/earlier.jsonl", changed: ["instructions"] },
        taskKey: h.tasks.get(h.taskId)?.key ?? "",
      }),
    );
    const reason = laneTurnText([
      h.inbox.get(restart) as NonNullable<ReturnType<typeof h.inbox.get>>,
    ]);
    await h.supervisor.watch.sweepTaskLane(h.taskId, Date.now());
    await vi.waitFor(() => expect(h.crewmate.promptCalls).toHaveLength(h.turns + 1));
    // What the captain allows and the policies now are read into the restart's own words.
    const closing = "The message that brought you back follows.";
    expect(reason).toContain(closing);
    expectInOrder(String(h.crewmate.promptCalls.at(-1)), [
      reason.slice(0, reason.indexOf(closing)).trim(),
      closing,
      ...h.notices.slice(0, 50),
    ]);
  });
});
