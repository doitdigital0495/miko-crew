import { SLIM_CONVERSATIONS_ORDER } from "@shared/conversationLimit";
import type { FmEvent } from "@shared/events";
import { describe, expect, it } from "vitest";
import type { TypedWake } from "../orchestrator/wakes";
import { conversationLimitHome } from "./conversationLimitHome";
import { WorkDevices } from "./workDevices";

/**
 * The ask (INA-792): "When slimming cannot reach 60 GB, show it and ask", and
 * the limit holds "on every computer".
 */

const GIB = 1024 ** 3;

function home() {
  const ordered: [string, unknown][] = [];
  const work = new WorkDevices();
  work.inReach = (id) => id !== "away";
  work.version = (id) =>
    ({ contract: "", changes: id === "older" ? [] : ["slim-conversations"] }) as never;
  work.attach({
    ask: async (device, channel) => {
      ordered.push([device, channel]);
      return { ok: true };
    },
    onWorkDevice: () => () => {},
    onViewDevice: () => () => {},
  });
  const wakes: TypedWake[] = [];
  const feed: FmEvent[] = [];
  const hooks = conversationLimitHome({
    work,
    devices: () => [{ id: "current" }, { id: "older" }, { id: "away" }],
    notify: (wake) => wakes.push(wake),
    broadcast: (event) => feed.push(event),
    log: () => {},
  });
  return { hooks, ordered, wakes, feed };
}

describe("what the home does about the limit on conversations", () => {
  it("asks only a computer in reach that answers the order to slim its copies", async () => {
    const { hooks, ordered } = home();
    await hooks.slimmed(["closed01"]);
    expect(ordered).toEqual([["current", SLIM_CONVERSATIONS_ORDER]]);
  });

  it("says a shortfall once, and asks again only 5 GB further on", () => {
    const { hooks, wakes, feed } = home();
    hooks.over(61 * GIB);
    hooks.over(61 * GIB);
    hooks.over(66 * GIB);
    expect(feed).toMatchObject([
      { type: "firstmate_note", tone: "warn" },
      { type: "firstmate_note", tone: "warn" },
    ]);
    // A wake is queued once for its name.
    expect(new Set(wakes.map((wake) => wake.once)).size).toBe(2);
    expect(wakes[0]?.facts).toEqual({
      kind: "conversations-over-limit",
      gigabytes: 61,
      limitGigabytes: 60,
    });
  });
});
