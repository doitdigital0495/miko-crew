import * as m from "@shared/i18n/messages.generated";
import type {
  IntegrationSettingsPatch,
  IntegrationsView,
  IntegrationView,
} from "@shared/integrations";
import type { IntegrationActionSpec } from "./binding";
import type { IntegrationConnectionNames, IntegrationRow as Row } from "./connectionNames";
import { commandRevision, replaceCommand } from "./connectionRows";
import { assertNameFree } from "./nameRefusals";
import { IntegrationRefusal, type IntegrationsServiceOptions } from "./serviceTypes";
import { keptNames } from "./splitActions";
import { type IntegrationSettings, saveActionSwitches } from "./store";
import type { ConnectionUseOnGate } from "./useOn";

/** What an edit reads and tells of the integrations service, which owns the rows. */
export type ConnectionEditsHost = {
  byId: (id: string) => Row;
  viewOf: (row: Row) => IntegrationView;
  grantAll: (row: Row, specs: readonly IntegrationActionSpec[], allowed: boolean) => void;
  changed: () => IntegrationsView;
};

/**
 * What the captain edits of one connection: the command a program runs by,
 * and its settings - name, paused, which actions are off and Use on.
 */
export class ConnectionEdits {
  constructor(
    private readonly options: Pick<
      IntegrationsServiceOptions,
      "store" | "ruleChanged" | "pausedChanged"
    >,
    private readonly names: IntegrationConnectionNames,
    private readonly useOn: ConnectionUseOnGate,
    private readonly host: ConnectionEditsHost,
  ) {}

  async editRuns(id: string, runs: string, expected?: string): Promise<IntegrationsView> {
    const row = this.host.byId(id);
    if (!row.binding.editRuns || !row.connection.canEditRuns)
      throw new IntegrationRefusal(m.integrationsMcpEditUnavailable());
    if (expected !== undefined && expected !== commandRevision(row))
      throw new IntegrationRefusal(m.integrationsMcpEditChanged());
    let saved: Row | undefined;
    await row.binding.editRuns(id, runs, (save) => {
      const ref = replaceCommand(this.options.store, row, save);
      const connection = row.binding.connections().find((entry) => entry.id === id);
      if (connection)
        saved = { ...row, connection, ref, settings: this.options.store.read()[id] ?? {} };
    });
    try {
      return this.host.changed();
    } catch (error) {
      if (!saved || !(error instanceof Error) || !("code" in error)) throw error;
      // A receipt must not replace a list or row a caller has read more recently.
      const revision = commandRevision(saved);
      return {
        integrations: [],
        addable: [],
        refreshPending: { id, name: this.names.rowName(saved), revision },
      };
    }
  }

  configure(id: string, patch: IntegrationSettingsPatch): IntegrationsView {
    const row = this.host.byId(id);
    const all = this.options.store.read();
    const next: IntegrationSettings = { ...(all[id] ?? {}) };
    if (patch.name !== undefined) {
      // A reset is a rename to the default name, checked the same way (INF-938).
      const name = patch.name ?? this.names.defaultName(row);
      assertNameFree(this.names, name, id);
      if (name === this.names.defaultName(row)) delete next.name;
      else next.name = name;
      delete next.renamed;
    }
    if (patch.paused !== undefined) {
      if (patch.paused) next.paused = true;
      else delete next.paused;
    }
    if (patch.actions) {
      // The list as it holds now, an old broad name standing for what it was split into.
      if (row.settings.off) next.off = row.settings.off;
      const flipped = saveActionSwitches(
        this.options.store,
        row,
        this.host.viewOf(row).name,
        next,
        patch.actions,
        patch.actionTools,
      );
      const off = keptNames(next.off ?? [], row.connection);
      if (off.length > 0) next.off = off;
      else delete next.off;
      this.host.grantAll(
        row,
        row.connection.actions.filter((spec) => flipped.includes(spec.name)),
        false,
      );
    }
    if (patch.useOn !== undefined) this.useOn.save(row, patch.useOn);
    if (Object.keys(next).length > 0) all[id] = next;
    else delete all[id];
    this.options.store.write(all);
    if (patch.paused !== undefined) this.options.pausedChanged?.(id);
    const view = this.host.changed();
    // Only once the switch is saved, since a redrawn question reads it (`actionRule`).
    if (patch.actions) this.options.ruleChanged?.();
    return view;
  }
}
