import * as m from "@shared/i18n/messages.generated";
import {
  INTEGRATION_EFFECT_WORDS,
  INTEGRATIONS_MCP_WORDS,
  type IntegrationActionGroup,
  type IntegrationActionView,
  type IntegrationEffect,
  type IntegrationPlacesView,
  type IntegrationRule,
  type IntegrationRulesChoice,
  type IntegrationView,
  integrationGroupChosen,
  integrationGroupRule,
  integrationGroups,
} from "@shared/integrations";
import { memo, type ReactNode, useId, useRef, useState } from "react";
import { Badge, Input, Switch } from "../design";
import { integrationEventLabel } from "./automationParts";
import { FIRSTMATE_SELECT_STYLE } from "./GeneralTab";
import { GroupedActions } from "./IntegrationGroups";
import { ActionPlaceKept, ActionPlaces, DirectionYeses, TaskYeses } from "./IntegrationPlaces";
import { ActionRule, AskerLine, ruleWords } from "./IntegrationRule";

export const pressKey = (id: string, action: string) => `${id}\n${action}`;

/** Past this many actions the groups start closed and a search field stands over them. */
const OPEN_ACTIONS_MAX = 8;

/** A group choice's value while its actions differ, which only shows and is never sent. */
const PER_ACTION = "per-action";

type ActionsProps = {
  integration: IntegrationView;
  places: IntegrationPlacesView;
  /** The rules just pressed, by `pressKey`, shown until the core answers. */
  pressed?: ReadonlyMap<string, IntegrationRule>;
  onForget: (action: string, scope: string) => void;
  onAction: (name: string, enabled: boolean) => void;
  onRule: (name: string, allowed: boolean) => void;
  /** Absent where the first mate's computer takes no rule for a group. */
  onRules?: (choice: IntegrationRulesChoice) => void;
  /** A standing rule for one effect's line (docs/integrations.md, "Group rules"). */
  onGroupRule?: (effect: IntegrationEffect, allowed: boolean) => Promise<unknown>;
};

type RenderAction = (action: IntegrationActionView) => ReactNode;

/**
 * A plain MCP server, whose kind names no group and no consent of an action's
 * own, draws under one line per effect with a standing rule that a tool the
 * server adds later takes. Every other connection keeps its named groups.
 */
function takesGroupRules(integration: IntegrationView): boolean {
  return (
    integration.kind === "mcp" &&
    integration.actions.every((action) => !action.group && !action.startsOff && !action.tool)
  );
}

/**
 * An open row's actions in their groups (docs/integrations.md, "Groups" and
 * "Group rules"): what each does, its rule, and its switch; then what it can
 * tell - an MCP server's "A resource changed" - which a rule in Automation
 * listens to.
 */
export function IntegrationActions(props: ActionsProps) {
  const { integration, places, pressed, onGroupRule } = props;
  // The same three functions on every draw, calling the newest ones given, so
  // an action whose line did not change is not drawn again.
  const given = useRef(props);
  given.current = props;
  const [calls] = useState(() => ({
    onForget: (action: string, scope: string) => given.current.onForget(action, scope),
    onAction: (name: string, enabled: boolean) => given.current.onAction(name, enabled),
    onRule: (name: string, allowed: boolean) => given.current.onRule(name, allowed),
  }));
  const asker = integration.asker;
  const line: RenderAction = (action) => {
    const rule = action.enabled ? pressed?.get(pressKey(integration.id, action.name)) : undefined;
    return (
      <IntegrationActionLine
        key={action.name}
        action={rule && rule !== action.rule ? { ...action, rule } : action}
        asker={asker}
        places={places.places.filter(
          (place) => place.integration === integration.id && place.action === action.name,
        )}
        {...calls}
      />
    );
  };
  const groupRules = integration.groupRules;
  return (
    <>
      <AskerLine integration={integration} />
      {groupRules && onGroupRule && takesGroupRules(integration) ? (
        <ul
          className="fm-integrations-actions"
          aria-label={m.settingsIntegrationsActionsLabel({ name: integration.name })}
          data-integration-actions={integration.id}
        >
          <GroupedActions
            integration={{ ...integration, groupRules }}
            renderAction={line}
            onGroupRule={onGroupRule}
          />
          <EventLines integration={integration} />
        </ul>
      ) : (
        <NamedGroups {...props} renderAction={line} />
      )}
      <TaskYeses integration={integration} tasks={places.tasks} />
      {integration.actions.some((action) => action.effect === "changes") &&
      (integration.kind === "github" || integration.host) ? (
        <DirectionYeses directions={places.directions} />
      ) : null}
    </>
  );
}

function EventLines({ integration }: { integration: IntegrationView }) {
  return integration.events?.map((event) => (
    <li key={`event-${event.name}`} data-integration-event={event.name}>
      <span className="fm-integrations-action-label">
        {integrationEventLabel(integration, event)}
      </span>
      <Badge tone="outline">{INTEGRATIONS_MCP_WORDS.events}</Badge>
      <span />
      <span />
    </li>
  ));
}

/** The named groups, each with one choice for all of it, and a search field over many. */
function NamedGroups(props: ActionsProps & { renderAction: RenderAction }) {
  const { integration } = props;
  const [query, setQuery] = useState("");
  const [toggled, setToggled] = useState<Readonly<Record<string, boolean>>>({});
  const many = integration.actions.length > OPEN_ACTIONS_MAX;
  const words = query.trim().toLocaleLowerCase();
  const finding = many && words !== "";
  const groups = integrationGroups(integration.actions)
    .map((group) => ({
      ...group,
      shown: finding ? group.actions.filter((action) => matches(words, group, action)) : null,
    }))
    .filter((group) => group.shown?.length !== 0);
  return (
    <section
      className="fm-integrations-groups"
      aria-label={m.settingsIntegrationsActionsLabel({ name: integration.name })}
      data-integration-actions={integration.id}
    >
      {many && (
        <Input
          type="search"
          aria-label={m.settingsIntegrationsActionFind()}
          placeholder={m.settingsIntegrationsActionFind()}
          autoComplete="off"
          spellCheck={false}
          data-integration-actions-find=""
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || event.nativeEvent.isComposing || query === "") return;
            // The first Escape empties the field; only the next one leaves Settings.
            event.preventDefault();
            event.stopPropagation();
            setQuery("");
          }}
        />
      )}
      {groups.map(({ shown, ...group }) => (
        <ActionGroup
          key={group.id}
          {...props}
          group={group}
          found={shown}
          open={toggled[group.id] ?? !many}
          onOpen={(open) => setToggled({ ...toggled, [group.id]: open })}
        />
      ))}
      {many && (
        <p role="status" className="fm-integrations-actions-none">
          {finding && groups.length === 0
            ? m.settingsIntegrationsActionNoMatch({ query: query.trim() })
            : ""}
        </p>
      )}
      {!finding && integration.events && integration.events.length > 0 && (
        <ul className="fm-integrations-actions">
          <EventLines integration={integration} />
        </ul>
      )}
    </section>
  );
}

/** An action answers to its own words, its name as the crew writes it, and its group's words. */
function matches(
  words: string,
  group: IntegrationActionGroup,
  action: IntegrationActionView,
): boolean {
  return [action.label, action.name, action.name.replaceAll("_", " "), group.label].some((text) =>
    text.toLocaleLowerCase().includes(words),
  );
}

/** One named group: its disclosure, how many of it are off, its one choice, and its actions. */
function ActionGroup({
  integration,
  onRules,
  renderAction,
  group,
  found,
  open,
  onOpen,
}: ActionsProps & {
  renderAction: RenderAction;
  group: IntegrationActionGroup & { actions: IntegrationActionView[] };
  /** The actions a search found in it, or null while nothing is searched for. */
  found: IntegrationActionView[] | null;
  open: boolean;
  onOpen: (open: boolean) => void;
}) {
  const listId = useId();
  const asker = integration.asker;
  const { actions } = group;
  const off = actions.filter((action) => !action.enabled).length;
  const drawn = found ?? (open ? actions : []);
  const title = (
    <>
      <span className="fm-integrations-group-label">{group.label}</span>
      <span className="fm-integrations-group-count">· {found?.length ?? actions.length}</span>
    </>
  );
  return (
    <div data-integration-group={group.id}>
      <div className="fm-integrations-group-head">
        {found ? (
          <span className="fm-integrations-group-title">{title}</span>
        ) : (
          <button
            type="button"
            className="fm-integrations-toggle fm-integrations-group-title"
            aria-expanded={open}
            aria-controls={listId}
            aria-label={m.settingsIntegrationsGroupLabel({
              group: group.label,
              count: actions.length,
            })}
            onClick={() => onOpen(!open)}
          >
            <Chevron open={open} />
            {title}
          </button>
        )}
        {off > 0 && off < actions.length && !found && (
          <span className="fm-integrations-group-off">
            {m.settingsIntegrationsGroupOff({ count: off })}
          </span>
        )}
        {onRules && !found && (
          <GroupChoice integration={integration} group={group} asker={asker} onRules={onRules} />
        )}
      </div>
      <ul
        id={listId}
        className="fm-integrations-actions"
        aria-label={group.label}
        hidden={drawn.length === 0}
      >
        {drawn.map(renderAction)}
      </ul>
    </div>
  );
}

/**
 * A group's one choice. Asks you and Always allowed leave an action that
 * starts off, or that the place marks destructive, as it is, since that one
 * is set by itself, and Off reaches every action (`integrationGroupChosen`).
 * A group of nothing but such actions is never offered Always allowed, so one
 * choice never lets a whole group of deletes run unasked.
 */
function GroupChoice({
  integration,
  group,
  asker,
  onRules,
}: {
  integration: IntegrationView;
  group: IntegrationActionGroup & { actions: IntegrationActionView[] };
  asker?: string;
  onRules: (choice: IntegrationRulesChoice) => void;
}) {
  const { actions } = group;
  const rule = integrationGroupRule(actions);
  const deletes = actions.every((action) => action.startsOff || action.destructive);
  const choose = (picked: IntegrationRule) => {
    const chosen = picked === "never" ? actions : integrationGroupChosen(actions);
    const tools = chosen.flatMap(({ name, tool }) => (tool ? [[name, tool] as const] : []));
    onRules({
      rule: picked,
      actions: chosen.map((action) => action.name),
      ...(integration.runsRevision ? { expected: integration.runsRevision } : {}),
      ...(tools.length > 0 ? { tools: Object.fromEntries(tools) } : {}),
    });
  };
  return (
    <select
      className="fm-integrations-group-choice"
      style={{ ...FIRSTMATE_SELECT_STYLE, fontFamily: "var(--font-ui)" }}
      aria-label={m.settingsIntegrationsGroupChoice({ group: group.label })}
      data-integration-group-choice={rule ?? PER_ACTION}
      value={rule ?? PER_ACTION}
      onChange={(event) => choose(event.currentTarget.value as IntegrationRule)}
    >
      {rule === null && (
        <option value={PER_ACTION} disabled>
          {m.settingsIntegrationsGroupPerAction()}
        </option>
      )}
      <option value="ask">{ruleWords("ask", asker)}</option>
      {(!deletes || rule === "allow") && <option value="allow">{ruleWords("allow", asker)}</option>}
      <option value="never">{ruleWords("never", asker)}</option>
    </select>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      // physical: a half turn points the chevron up, which reads the same in both directions
      style={{ transform: open ? "rotate(180deg)" : "none" }}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

type ActionLineProps = {
  action: IntegrationActionView;
  asker: string | undefined;
  places: IntegrationPlacesView["places"];
  onForget: (action: string, scope: string) => void;
  onAction: (name: string, enabled: boolean) => void;
  onRule: (name: string, allowed: boolean) => void;
};

/**
 * Every view the core sends is new objects, so a line compares what it
 * shows: on a server of hundreds of actions, drawing every line again for
 * each change held the window's thread over 50 ms.
 */
const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const sameLine = (a: ActionLineProps, b: ActionLineProps) =>
  a.asker === b.asker &&
  a.onForget === b.onForget &&
  a.onAction === b.onAction &&
  a.onRule === b.onRule &&
  sameJson(a.action, b.action) &&
  sameJson(a.places, b.places);

/** One action's line - its label, effect, rule and switch - and the places under it. */
const IntegrationActionLine = memo(function IntegrationActionLine({
  action,
  asker,
  places,
  onForget,
  onAction,
  onRule,
}: ActionLineProps) {
  return (
    <>
      <li data-integration-action={action.name}>
        <span className="fm-integrations-action-label">
          {action.label}
          {action.destructive && (
            <span
              className="fm-integrations-action-destructive"
              data-integration-action-destructive={action.name}
            >
              <Badge tone="danger">{m.settingsIntegrationsDestructive()}</Badge>
            </span>
          )}
          {action.blocked && (
            <span
              className="fm-integrations-action-blocked"
              data-integration-action-blocked={action.name}
            >
              {m.integrationsMcpBlocked()}
            </span>
          )}
        </span>
        <Badge tone="outline">{INTEGRATION_EFFECT_WORDS[action.effect]}</Badge>
        <ActionRule action={action} asker={asker} onRule={onRule} />
        <Switch
          checked={action.enabled}
          aria-label={m.settingsIntegrationsActionOn({ action: action.label })}
          onChange={(enabled) => onAction(action.name, enabled)}
        />
      </li>
      <ActionPlaceKept action={action} asker={asker} />
      <ActionPlaces action={action.name} places={places} onForget={onForget} />
    </>
  );
}, sameLine);
