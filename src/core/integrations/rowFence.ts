import { randomBytes } from "node:crypto";
import { FENCE_VALUE_BYTES, type Fence, fenced } from "@shared/outsideData";
import type { IntegrationCaller, IntegrationLook } from "./binding";
import type { IntegrationRow as Row } from "./connectionNames";
import { FIRSTMATE_READER } from "./outsideReads";
import type { IntegrationsServiceOptions } from "./serviceTypes";

type FenceOptions = Pick<IntegrationsServiceOptions, "now" | "reads" | "panelReads">;

/**
 * A fresh fence for one answer or summary of a kind whose words anyone
 * can write (`IntegrationBinding.fence`): a random value nobody who wrote
 * them could know, and the moment they were read, noted against the
 * conversation that receives them so they go when due (`OutsideReads`).
 * A connection's own fence keeps no days, so its reads are not `noted`:
 * they never tie a reader to another kind's deletion.
 */
export function freshFence(
  options: FenceOptions,
  label: string,
  reader: IntegrationCaller,
  noted = true,
): Fence {
  const at = (options.now ?? Date.now)();
  if (noted) {
    if (reader.kind === "panel") options.panelReads?.(reader.panel.key, label, at);
    else options.reads?.note(reader.kind === "task" ? reader.taskId : FIRSTMATE_READER, at);
  }
  return { label, value: randomBytes(FENCE_VALUE_BYTES).toString("hex"), at };
}

/** A look's items fenced for their reader (`IntegrationsService.look`). */
export function fenceLook(
  options: FenceOptions,
  row: Row,
  look: IntegrationLook,
  reader: IntegrationCaller,
): IntegrationLook {
  const label = row.connection.fence ?? row.binding.fence;
  if (!label) return look;
  // A rule's events reach the first mate; a panel's, that panel; a hold's
  // rule's, its task. A rule's run also keeps a copy in Automation's
  // history, which the first mate's pass cleans, so that is noted too.
  if (reader.kind === "task" && look.items.length > 0 && !row.connection.fence)
    options.reads?.note(FIRSTMATE_READER, (options.now ?? Date.now)());
  return {
    ...look,
    items: look.items.map((item) => ({
      ...item,
      summary: fenced(item.summary, freshFence(options, label, reader, !row.connection.fence)),
    })),
  };
}
