import { cutText } from "@shared/textCut";
import type { ScheduleRecord, ScheduleSpec } from "../storage/scheduleStore";
import { scheduleText } from "./scheduleTimes";

const PROMPT_EXCERPT = 80;

export function label(record: Pick<ScheduleRecord, "name" | "prompt">): string {
  return record.name ?? cutText(record.prompt, PROMPT_EXCERPT);
}

function recalledText(count: number): string {
  return count > 0 ? ` (${count} unsent ${count === 1 ? "prompt" : "prompts"} taken back)` : "";
}

/**
 * What each change to a rule says (docs/automation.md, "Where it shows"):
 * its own feed line, or the words of the trail a caller leaves for it.
 */
export const automationWords = {
  created: (draft: boolean, spec: ScheduleSpec, prompt: string) =>
    `${draft ? "Automation saved as a draft" : "Scheduled"} - ${scheduleText(spec)}: ${cutText(prompt, PROMPT_EXCERPT)}`,
  saved: (turnedOn: boolean, spec: ScheduleSpec, prompt: string, recalled = 0) =>
    `${turnedOn ? "Automation turned on" : "Automation saved"} - ${scheduleText(spec)}: ${cutText(prompt, PROMPT_EXCERPT)}${recalledText(recalled)}`,
  paused: (rule: Pick<ScheduleRecord, "name" | "prompt">, recalled = 0) =>
    `Automation paused - ${label(rule)}${recalledText(recalled)}`,
  resumed: (rule: Pick<ScheduleRecord, "name" | "prompt">) => `Automation resumed - ${label(rule)}`,
  pausedAll: (count: number, recalled = 0) =>
    `Automation paused - ${count} ${count === 1 ? "rule" : "rules"}${recalledText(recalled)}`,
  cancelled: (prompt: string) => `Schedule cancelled - ${cutText(prompt, PROMPT_EXCERPT)}`,
  notes: (rule: Pick<ScheduleRecord, "name" | "prompt">, cleared: boolean) =>
    `Automation notes ${cleared ? "cleared" : "saved"} - ${label(rule)}`,
  resynced: (rule: Pick<ScheduleRecord, "name" | "prompt">, integration: string) =>
    `Automation lost its place in ${integration} and listens again from now; nothing was sent for the gap - ${label(rule)}`,
};
