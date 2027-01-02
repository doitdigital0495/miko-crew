import { integrationRule } from "@shared/integrations";
import type { OutsideCaller } from "../yeses/outsideYeses";
import type { AheadAnswer } from "./askAhead";
import type { IntegrationActionSpec, IntegrationAnswer, IntegrationCaller } from "./binding";
import type { CallConsent } from "./callConsent";
import type { IntegrationRow as Row } from "./connectionNames";
import type { ActionLens } from "./listedActions";
import { READER_REFUSED_KINDS, READER_RULES, READER_WORDS, type ReaderRule } from "./readerReach";
import { isIntegrationAnswer, type TaskIntegrations } from "./serviceTypes";
import { actionEnabled } from "./store";
import type { ConnectionUseOnGate } from "./useOn";

/** What a reader's reach asks of the integrations service, its one door. */
export type ReaderDoor = {
  rows: () => Row[];
  find: (name: string, caller: IntegrationCaller) => Row | IntegrationAnswer;
  useOn: ConnectionUseOnGate;
  consent: CallConsent;
  rosterEntry: (row: Row, lens: ActionLens) => Record<string, unknown>;
  show: (
    name: string,
    action: string | undefined,
    lens: (row: Row) => ActionLens,
  ) => Record<string, unknown> | IntegrationAnswer;
  denied: (row: Row, spec: IntegrationActionSpec) => boolean;
  call: (
    caller: IntegrationCaller,
    name: string,
    action: string,
    input: unknown,
    reason?: string,
    replaces?: string,
    signal?: AbortSignal,
  ) => Promise<IntegrationAnswer>;
  ahead: (rows: unknown) => Promise<AheadAnswer>;
};

/**
 * What an unsafe data reader reaches (docs/agents-reach.md, "An unsafe
 * data reader"): every integration but those where projects live, under
 * its task's rules (`call`), with each action's rule as it holds for the
 * reader: allow only where the call would run without the captain's click.
 * Neither its list nor a show names the account a connection signed in as.
 */
export function readerIntegrations(taskId: string, door: ReaderDoor): TaskIntegrations {
  const caller: IntegrationCaller = { kind: "task", taskId };
  const reach = (name: string): Row | IntegrationAnswer => {
    const row = door.find(name, caller);
    if ("connection" in row && READER_REFUSED_KINDS.has(row.binding.kind))
      return { text: READER_WORDS.forge, refused: "refused" };
    if ("connection" in row) return door.useOn.refused(caller, row) ?? row;
    return row;
  };
  const lens = (row: Row): ActionLens => ({
    rule: (spec) => readerRule(door.consent, taskId, row, spec),
    rules: READER_RULES,
    denied: (spec) => door.denied(row, spec),
  });
  return {
    list: async () =>
      door
        .rows()
        .filter(
          (row) => !READER_REFUSED_KINDS.has(row.binding.kind) && !door.useOn.refused(caller, row),
        )
        .map((row) => {
          // The signed-in account is the captain's own, which a reader could carry off.
          const { account: _account, ...entry } = door.rosterEntry(row, lens(row));
          return entry;
        }),
    show: async (name, _signal, action) => {
      const row = reach(name);
      if (!("connection" in row)) return row;
      const whole = door.show(name, action, lens);
      if (isIntegrationAnswer(whole)) return whole;
      const { account: _account, ...shown } = whole;
      return shown;
    },
    call: (name, action, input, signal, reason, replaces) =>
      door.call(caller, name, action, input, reason, replaces, signal),
    // A reader's task is refused there: its calls wait one at a time.
    ahead: (rows) => door.ahead(rows),
  };
}

/** An action's rule as it holds for an unsafe data reader, as the one check answers a reader's call. */
function readerRule(
  consent: CallConsent,
  taskId: string,
  row: Row,
  spec: IntegrationActionSpec,
): ReaderRule {
  // A file-saving action is refused for a reader (`fileRefusal`) whatever the captain set.
  if (spec.delivers === "file") return "closed";
  if (!actionEnabled(row.settings, spec, row.startsOffOn)) return integrationRule(false, false);
  const reader: OutsideCaller = {
    kind: "task",
    taskId,
    reader: true,
    mode: consent.mode(taskId),
  };
  return integrationRule("goes" in consent.cover(reader, row, spec, undefined), true);
}
