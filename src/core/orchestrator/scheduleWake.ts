import type { ScheduleRecord, ScheduleSpec } from "../storage/scheduleStore";
import type { TypedWake, WakeFacts } from "./wakes";

/** A rule's scheduled wake: its prompt as sent, its authority, the rule and its project. */
export function wakeOf(
  record: ScheduleRecord,
  run: {
    prompt: string;
    catchUp: boolean;
    missed: number;
    run: number;
    waited?: true;
    again?: number;
    after?: number;
    events?: { integration: string; label: string; count: number; onlyIf?: string };
  },
  project: { key: string; name: string } | undefined,
  repository?: { name: string; file: string; commit: string },
): TypedWake {
  const facts: WakeFacts = {
    kind: "scheduled",
    prompt: run.prompt,
    catchUp: run.catchUp,
    captainRequested: record.captainRequested === true,
    ...(run.missed > 0 ? { missed: run.missed } : {}),
    ...(run.waited ? { waited: true as const } : {}),
    ...(run.again ? { again: run.again } : {}),
    ...(run.after !== undefined ? { after: run.after } : {}),
    ...(run.events ? { events: run.events } : {}),
    run: run.run,
    rule: { id: record.id, ...(record.name ? { name: record.name } : {}) },
    ...(project ? { project } : {}),
    ...(repository ? { repository } : {}),
  };
  return { facts };
}

/** A spec without what an event rule waits for: the schedule alone. */
export function unscreened(spec: ScheduleSpec): ScheduleSpec {
  if (spec.kind !== "event") return spec;
  const { waitsFor: _waitsFor, ...rest } = spec;
  return rest;
}
