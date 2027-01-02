import {
  type IntegrationView,
  integrationRenameWords,
  integrationRule,
  integrationRuleSchema,
} from "@shared/integrations";
import type { McpPolicy } from "@shared/mcpPolicy";
import { SEVERAL_WORDS } from "./accounts";
import { APP_EVENTS, appEventSource } from "./appEvents";
import type { IntegrationActionSpec, IntegrationAnswer, IntegrationCaller } from "./binding";
import type { IntegrationRow as Row } from "./connectionNames";
import { heldFacts } from "./heldWords";
import type { ActionLens } from "./listedActions";
import { mcpToolDenied } from "./mcpLimits";
import type { IntegrationsServiceOptions } from "./serviceTypes";
import { listedRow, shownAppEvents, shownRow } from "./shownRows";
import { type ConnectionUseOnGate, USE_ON_ROSTER_WORDS } from "./useOn";

/** The store's type by the method that makes it: an import of `ruleReads.ts` here would stop it inheriting the store's tests (docs/testing/integrations-service-owners.md). */
type RuleReads = ReturnType<IntegrationsServiceOptions["store"]["ruleReads"]>;

/** What the roster reads of the integrations service, which owns the rows. */
export type RosterHost = {
  rows: () => Row[];
  find: (
    name: string,
    rows?: Row[],
    pinning?: boolean,
    caller?: IntegrationCaller,
  ) => Row | IntegrationAnswer;
  viewOf: (row: Row, reads?: RuleReads) => IntegrationView;
  allowed: (row: Row, spec: IntegrationActionSpec, reads?: RuleReads) => boolean;
  isEnabled: (row: Row, spec: IntegrationActionSpec) => boolean;
  mcpPolicy: () => McpPolicy;
};

/**
 * What the integrations tell an agent of themselves (docs/integrations.md,
 * "How the first mate reaches them" and "How a crewmate reaches them"): the
 * first mate's one line, the list of what a caller may reach, and one
 * integration shown whole.
 */
export class IntegrationRoster {
  constructor(
    private readonly options: Pick<IntegrationsServiceOptions, "store">,
    private readonly useOn: ConnectionUseOnGate,
    private readonly host: RosterHost,
  ) {}

  /**
   * The first mate's roster line for its context block: each integration's
   * name and who it is signed in as, and nothing of its actions, so an
   * integration nobody uses costs one name. Undefined with none.
   */
  rosterLine(): string | undefined {
    const rows = this.host.rows();
    if (rows.length === 0) return undefined;
    const views = rows.map((row) => this.host.viewOf(row));
    const line = rows
      .map((row, index) => {
        const view = views[index] as IntegrationView;
        const facts = [
          view.account ? `signed in as ${view.account}` : undefined,
          row.shared ? `connection ${row.ref}` : undefined,
          // i18n-exempt: words served to the first mate, which stay English
          view.useOn || view.useOnUnread ? "limited by Use on" : undefined,
          view.paused ? "paused" : undefined,
          heldFacts(view).heldWhy,
          view.renamed ? integrationRenameWords(view.renamed) : undefined,
          view.health === "needs_reauth" ? "needs a sign-in again" : undefined,
        ].filter(Boolean);
        return facts.length > 0 ? `${view.name} (${facts.join(", ")})` : view.name;
      })
      .join("; ");
    const notes = [
      rows.some((row) => row.shared) ? SEVERAL_WORDS : undefined,
      views.some((view) => view.useOn || view.useOnUnread) ? USE_ON_ROSTER_WORDS : undefined,
    ].filter(Boolean);
    return notes.length > 0 ? `${line}. ${notes.join(" ")}` : line;
  }

  /**
   * Every integration a caller may reach, its actions counted by group; their
   * names are `show`'s. `keep` leaves rows out of the one read, since each read
   * of the rows tidies the rule files.
   */
  roster(keep: (row: Row) => boolean = () => true): Record<string, unknown>[] {
    return [
      ...this.host
        .rows()
        .filter(keep)
        .map((row) => this.rosterEntry(row)),
      ...APP_EVENTS.map((source) => ({
        name: source.name,
        id: source.id,
        kind: "app",
        events: source.events.map((event) => event.name),
      })),
    ];
  }

  /** The captain's rules, as every caller but an unsafe data reader reads them. */
  lens(row: Row, reads = this.options.store.ruleReads()): ActionLens {
    const policy = this.host.mcpPolicy();
    return {
      rule: (spec) =>
        integrationRule(this.host.allowed(row, spec, reads), this.host.isEnabled(row, spec)),
      rules: integrationRuleSchema.options,
      denied: (spec) => mcpToolDenied(policy, row.connection, spec),
    };
  }

  rosterEntry(row: Row, lens?: ActionLens): Record<string, unknown> {
    const reads = this.options.store.ruleReads();
    return listedRow(row, this.host.viewOf(row, reads), lens ?? this.lens(row, reads));
  }

  /**
   * One integration's actions by name with each one's group, effect and
   * rule; with `action`, that action alone with what it does and its input's
   * JSON Schema. `lens` narrows either to what its caller reaches. With a
   * caller, a connection its Use on keeps from that caller is refused, naming
   * the setting.
   */
  show(
    name: string,
    action?: string,
    caller?: IntegrationCaller,
    lens?: (row: Row) => ActionLens,
  ): Record<string, unknown> | IntegrationAnswer {
    const own = appEventSource(name);
    if (own) return shownAppEvents(own, action);
    const row = this.host.find(name, undefined, false, caller);
    if (!("connection" in row)) return row;
    const outside = caller && this.useOn.refused(caller, row);
    if (outside) return outside;
    const reads = this.options.store.ruleReads();
    return shownRow(
      row,
      this.host.viewOf(row, reads),
      lens ? lens(row) : this.lens(row, reads),
      action,
    );
  }
}
