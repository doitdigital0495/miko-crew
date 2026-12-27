/**
 * Approvals upstream widened that Miko Crew holds, read back over records
 * saved while they counted more widely: a saved record never becomes wider.
 */
import type { ValidationPermission } from "@shared/liveValidation";
import { validationEffectActsAt } from "@shared/liveValidation";
import { describe, expect, it } from "vitest";
import { createEnvironment } from "../../../tests/helpers/liveValidation";
import { seedDelivery } from "../../../tests/helpers/taskDelivery";
import { keptWriteHand } from "../integrations/keptWriteHand";
import { openInMemoryDatabase } from "../storage/db";
import { sameWorkAllowances } from "./alreadyAllowed";
import { seedTask } from "./seedTask";
import { TaskService } from "./taskService";

const asked = "a".repeat(40);
const later = "b".repeat(40);

describe("held approvals over saved records", () => {
  it("keeps a saved write approval to the version it was asked at", () => {
    const request = createEnvironment(asked);
    for (const state of ["requested", "approved"] as const) {
      const permission = { request, state } as unknown as ValidationPermission;
      expect(validationEffectActsAt(permission, asked)).toBe(true);
      expect(validationEffectActsAt(permission, later)).toBe(false);
    }
  });

  it("serves no takeover the Allow for this task a closed record still holds", () => {
    const tasks = new TaskService({ db: openInMemoryDatabase(), strict: true });
    const given = seedTask(tasks, { id: "given", title: "File it", status: "running" });
    const takeover = seedTask(tasks, { id: "takeover", title: "Carry on", status: "running" });
    tasks.graph.link(given.id, takeover.id, "replaced-by", "firstmate");
    tasks.close(given.id, { status: "dropped", reason: "cancelled", actor: "firstmate" });
    seedDelivery(tasks, given.id, {
      integrationAllowances: [
        {
          connection: "c-github",
          action: "write",
          signature: "[]",
          scope: "POST /repos/octo/meterbox",
          words: "changes in octo/meterbox",
          mark: "",
          at: 1,
          card: "integration-ask-ia1",
        },
      ],
    });
    expect(sameWorkAllowances(tasks, takeover.id)).toEqual([]);
  });

  it("sends no kept github_write on a yes given to the connection", () => {
    const integrations = { connectionSending: () => "c-github" };
    const hand = keptWriteHand(integrations as never, () => true);
    expect(hand.connection("task", "github.com" as never)).toBeUndefined();
  });
});
