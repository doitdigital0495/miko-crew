import { describe, expect, it, vi } from "vitest";
import {
  fakeClockEachTest,
  fakeSession,
  notifyProse,
  setup,
  tick,
} from "../../../tests/helpers/firstmateHarness";

// This file chains real git and is not about the utility-QoS clamp, so what
// the product spawns runs at this run's own priority (tests/helpers/unclampedQos.ts).
vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

fakeClockEachTest();

// A close that threw left the first mate busy for hours: a 2.29 GB conversation
// could not be read, and every later message stayed unread on its lane.
describe("a turn whose close throws", () => {
  it.each(["nothing", "the served record", "another step of the close"])(
    "frees the first mate and serves the next message when %s fails",
    async (failing) => {
      const session = fakeSession();
      session.servedState = () => {
        // What Electron's Buffer.alloc throws past its limit.
        if (failing === "the served record") throw new RangeError("Array buffer allocation failed");
        return undefined;
      };
      const settled = vi.fn();
      const { agent, db, events, supervisor } = setup({ session, onTurnSettled: settled });
      const turnEnded = vi.spyOn(supervisor.intake, "firstmateTurnEnded");
      void agent.converse("What is the crew doing?");
      await tick();
      notifyProse(
        db,
        agent,
        "[fm-op] crewmate 1 reported on task ab12: done",
        "crewmate-report",
        "ab12",
      );
      await tick();
      expect(session.prompts).toHaveLength(1);
      // Set now, so it is the close that meets it and not the turn's start.
      if (failing === "another step of the close") {
        vi.spyOn(supervisor.cards.hostCards, "withdrawHostCard").mockImplementationOnce(() => {
          throw new Error("the card store is locked");
        });
      }

      session.emitTurnEnd("The crew is idle.");
      session.resolveNextPrompt();
      await tick();
      // The app's minute pass pokes the lane again.
      agent.pokeInbox();
      await tick();

      // An unreadable record costs only its provenance: the close runs to its end.
      expect(settled).toHaveBeenCalledTimes(failing === "another step of the close" ? 0 : 1);
      expect(events).toContainEqual({ type: "firstmate_state", busy: false });
      // Parent tasks held during the turn are judged again.
      expect(turnEnded).toHaveBeenCalledWith(true);
      expect(session.prompts).toHaveLength(2);
      expect(session.prompts[1]).toContain("crewmate 1 reported on task ab12: done");
      agent.dispose();
    },
  );
});
