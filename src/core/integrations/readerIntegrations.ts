import { integrationRule } from "@shared/integrations";
import type { IntegrationActionSpec, IntegrationAnswer } from "./binding";
import type { IntegrationRow as Row } from "./connectionNames";
import type { ActionLens } from "./listedActions";
import { READER_REFUSED_KINDS, READER_RULES, READER_WORDS, type ReaderRule } from "./readerReach";
import { isIntegrationAnswer, type TaskIntegrations } from "./serviceTypes";

/** What a reader's reach asks of the integrations service, its one door. */
export type ReaderDoor = {
  rows: () => Row[];
  find: (name: string) => Row | IntegrationAnswer;
  rosterEntry: (row: Row, lens: ActionLens) => Record<string, unknown>;
  show: (
    name: string,
    action: string | undefined,
    lens: (row: Row) => ActionLens,
  ) => Record<string, unknown> | IntegrationAnswer;
  approvals: () => Record<string, Record<string, string>>;
  isEnabled: (row: Row, spec: IntegrationActionSpec) => boolean;
  /** Whether the call would run without the captain's click (`IntegrationsService.runsForReader`). */
  runs: (
    row: Row,
    spec: IntegrationActionSpec,
    approvals: Record<string, Record<string, string>>,
  ) => boolean;
  denied: (row: Row, spec: IntegrationActionSpec) => boolean;
  call: TaskIntegrations["call"];
  ahead: NonNullable<TaskIntegrations["ahead"]>;
};

/**
 * What an unsafe data reader reaches (docs/agents-reach.md, "An unsafe
 * data reader"): every integration but those where projects live, under
 * its task's rules (`call`), with each action's rule as it holds for the
 * reader: allow only where the call would run without the captain's click.
 * Neither its list nor a show names the account a connection signed in as.
 */
export function readerIntegrations(door: ReaderDoor): TaskIntegrations {
  const reach = (name: string): Row | IntegrationAnswer => {
    const row = door.find(name);
    if ("connection" in row && READER_REFUSED_KINDS.has(row.binding.kind))
      return { text: READER_WORDS.forge, refused: "refused" };
    return row;
  };
  const lens = (row: Row): ActionLens => {
    const approvals = door.approvals();
    return {
      rule: (spec) => readerRule(door, row, spec, approvals),
      rules: READER_RULES,
      denied: (spec) => door.denied(row, spec),
    };
  };
  return {
    list: async () =>
      door
        .rows()
        .filter((row) => !READER_REFUSED_KINDS.has(row.binding.kind))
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
    call: door.call,
    // A reader's task is refused there: its calls wait one at a time.
    ahead: door.ahead,
  };
}

/** An action's rule as it holds for an unsafe data reader. */
function readerRule(
  door: ReaderDoor,
  row: Row,
  spec: IntegrationActionSpec,
  approvals: Record<string, Record<string, string>>,
): ReaderRule {
  // A file-saving action is refused for a reader (`fileRefusal`) whatever the captain set.
  if (spec.delivers === "file") return "closed";
  if (!door.isEnabled(row, spec)) return integrationRule(false, false);
  return integrationRule(door.runs(row, spec, approvals), true);
}
