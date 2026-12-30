import type { IntegrationView } from "@shared/integrations";
import { SEVERAL_WORDS } from "./accounts";
import type { AppEventSource } from "./appEvents";
import type { IntegrationAnswer } from "./binding";
import type { IntegrationRow as Row } from "./connectionNames";
import { eventShown } from "./eventViews";
import { heldFacts } from "./heldWords";
import { type ActionLens, countedGroups, namedOnly, shownWhole } from "./listedActions";
import { placeAsksWords } from "./placeAsks";
import { splitNamed, splitWords } from "./splitActions";
import { USE_ON_ROSTER_WORDS } from "./useOn";

type Shown = Record<string, unknown> | IntegrationAnswer;

/** One connection as `IntegrationsService.roster` lists it: its facts, and its actions counted by group. */
export function listedRow(row: Row, view: IntegrationView, lens: ActionLens) {
  return {
    name: view.name,
    id: view.id,
    connection: row.ref,
    kind: view.kind,
    ...(view.renamed ? { renamed: view.renamed } : {}),
    ...(view.account ? { account: view.account } : {}),
    ...(row.shared ? { several: SEVERAL_WORDS } : {}),
    ...(view.useOn || view.useOnUnread ? { useOn: USE_ON_ROSTER_WORDS } : {}),
    ...(view.asker ? { asks: placeAsksWords(view.asker) } : {}),
    health: view.health,
    ...(view.paused ? { paused: true } : {}),
    ...heldFacts(view),
    groups: countedGroups(row.connection.actions, lens),
    ...(view.events ? { events: view.events.map((event) => event.name) } : {}),
  };
}

/** The app's own events as `IntegrationsService.show` answers them. */
export function shownAppEvents(own: AppEventSource, action?: string): Shown {
  if (action !== undefined)
    return {
      // i18n-exempt: words served to the crew, which stay English
      text: `${own.name} has events and no actions. Show ${own.name} without an action for them.`,
      refused: "invalid",
    };
  return {
    integration: own.name,
    id: own.id,
    kind: "app",
    about: "The app's own events: always there, with nothing to connect and no actions.",
    actions: [],
    events: own.events.map((spec) => eventShown(own.id, spec)),
  };
}

/** One connection as `IntegrationsService.show` answers it, or its one action whole. */
export function shownRow(
  row: Row,
  view: IntegrationView,
  seen: ActionLens,
  action?: string,
): Shown {
  if (action !== undefined) {
    const spec = row.connection.actions.find((entry) => entry.name === action);
    if (spec)
      return {
        integration: view.name,
        connection: row.ref,
        ...(view.paused ? { paused: true } : {}),
        ...heldFacts(view),
        action: shownWhole(spec, seen),
      };
    const split = splitNamed(row.connection, action);
    return {
      // i18n-exempt: words served to the crew, which stay English
      text: split
        ? `${splitWords(view.name, split)} Show one of those.`
        : `${view.name} has no action "${action}". Show ${view.name} without an action for its names.`,
      refused: "invalid",
    };
  }
  return {
    integration: view.name,
    id: view.id,
    connection: row.ref,
    kind: view.kind,
    ...(view.renamed ? { renamed: view.renamed } : {}),
    ...(view.account ? { account: view.account } : {}),
    ...(row.shared ? { several: SEVERAL_WORDS } : {}),
    health: view.health,
    ...(view.paused ? { paused: true } : {}),
    ...heldFacts(view),
    ...(view.asker ? { asks: placeAsksWords(view.asker) } : {}),
    ...(row.connection.about ? { about: row.connection.about } : {}),
    actions: namedOnly(row.connection.actions, seen),
    ...(row.connection.events?.length
      ? {
          events: row.connection.events.map((spec) => eventShown(view.id, spec)),
        }
      : {}),
  };
}
