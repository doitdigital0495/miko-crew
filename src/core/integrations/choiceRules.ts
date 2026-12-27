import type {
  IntegrationRulesChoice,
  IntegrationSettingsPatch,
  IntegrationsView,
} from "@shared/integrations";
import type { IntegrationYeses } from "../yeses/integrationYeses";
import type { IntegrationActionSpec } from "./binding";
import type { IntegrationRow as Row } from "./connectionNames";
import { checkGrant } from "./connectionRows";
import { chooseAsksAll } from "./placeAsks";
import { writeRules } from "./ruleWrites";
import { IntegrationRefusal } from "./serviceTypes";
import { checkActionSwitches, type IntegrationSettingsStore } from "./store";

// Settings' one choice for a group of actions, which `IntegrationsService` alone writes.

/** Save one rule for `specs`; true once something was written. */
export function grantRules(
  store: IntegrationSettingsStore,
  yeses: IntegrationYeses,
  row: Row,
  specs: readonly IntegrationActionSpec[],
  allowed: boolean,
): boolean {
  if (specs.length === 0) return false;
  writeRules(store, row.ref, specs, allowed);
  if (allowed) chooseAsksAll(store, row, specs, false);
  for (const spec of specs) yeses.setApart(row.ref, spec.name);
  return true;
}

/** What a group's choice asks of the integrations service. */
export type ChoiceDoor = {
  byId: (id: string) => Row;
  name: (row: Row) => string;
  isEnabled: (row: Row, spec: IntegrationActionSpec) => boolean;
  configure: (id: string, patch: IntegrationSettingsPatch) => IntegrationsView;
  store: IntegrationSettingsStore;
  grantAll: (row: Row, specs: readonly IntegrationActionSpec[], allowed: boolean) => void;
  ruleChanged: () => void;
  view: () => IntegrationsView;
};

/**
 * One rule for several actions at once: Settings' choice on a group. Every
 * action and every consent is checked before anything is written, so a
 * refused choice changes none of them.
 */
export function setRulesChoice(
  door: ChoiceDoor,
  id: string,
  { rule, actions, expected, tools }: IntegrationRulesChoice,
): IntegrationsView {
  const row = door.byId(id);
  const name = door.name(row);
  const specs = [...new Set(actions)].map((action) => {
    const spec = row.connection.actions.find((entry) => entry.name === action);
    if (!spec) throw new IntegrationRefusal(`${name} has no action ${action}.`);
    return spec;
  });
  if (rule === "never")
    return door.configure(id, {
      actions: Object.fromEntries(specs.map((spec) => [spec.name, false])),
    });
  const allowed = rule === "allow";
  if (allowed)
    for (const spec of specs)
      checkGrant(row, row.connection.canEditRuns ? expected : tools?.[spec.name], spec);
  const off = specs.filter((spec) => !door.isEnabled(row, spec));
  checkActionSwitches(row, name, Object.fromEntries(off.map((spec) => [spec.name, true])), tools);
  // Kept before an action is turned on, so none of them starts with the place asking.
  if (!allowed) chooseAsksAll(door.store, row, specs, true);
  if (off.length > 0)
    door.configure(id, {
      actions: Object.fromEntries(off.map((spec) => [spec.name, true])),
      ...(tools ? { actionTools: tools } : {}),
    });
  door.grantAll(door.byId(id), specs, allowed);
  door.ruleChanged();
  return door.view();
}
