import { homedir } from "node:os";
import { join } from "node:path";
import { settingFrom } from "@shared/envSettings";
import { SERVER_INTEGRATION_KINDS } from "@shared/forgeKinds";
import type { IntegrationPlacesView } from "@shared/integrations";
import type { EffectivePolicy } from "@shared/managedPolicy";
import type { McpPolicy } from "@shared/mcpPolicy";
import type { IntegrationAsk } from "@shared/writeAsk";
import type { ComputerPort } from "../computers/computers";
import { contractChange } from "../connection/contractChanges";
import type { CloudSandboxes } from "../environments/cloudSandboxes";
import type { CoreEventSink } from "../events";
import type { ForgeSignIns } from "../forge";
import type { HostCapabilities } from "../host";
import { hostEnv } from "../hostEnv";
import { isAllowedOpenExternalUrl } from "../openExternal";
import type { CrewSupervisor } from "../orchestrator/crewSupervisor";
import type { GithubGatewayService } from "../orchestrator/githubGateway";
import type { AppPaths } from "../paths";
import type { PanelOutsideData } from "../personal/panelOutsideData";
import type { ManagedPolicyOwner } from "../policy/managedPolicy";
import type { SignInReturnTo } from "../signInReturns";
import type { StandIns } from "../standIns";
import type { TaskRecord } from "../storage/taskRecords";
import { FIRSTMATE_USAGE_TASK_ID } from "../storage/usageStore";
import { sameWorkAllowances } from "../tasks/alreadyAllowed";
import type { TaskService } from "../tasks/taskService";
import { atUtilityQos } from "../utilityQos";
import type { IntegrationCaller } from "./binding";
import { INFINITARY_COMMAND } from "./commandWords";
import type { InsideJobModels } from "./insideJob";
import { integrationGateway } from "./integrationGateway";
import { keptWriteHand } from "./keptWriteHand";
import type { KeysReady } from "./keysReady";
import { OutsideReads } from "./outsideReads";
import { PanelAsks } from "./panelAsks";
import { bankIntegration } from "./providers/bank/bankIntegration";
import { ENABLE_BANKING_API_URL } from "./providers/bank/broker";
import { clickupIntegration } from "./providers/clickup/clickupIntegration";
import { cloudIntegration } from "./providers/cloud/cloudIntegration";
import { type DiscordBinding, discordIntegration } from "./providers/discord/discordIntegration";
import { EBOEKHOUDEN_API_URL } from "./providers/eboekhouden/broker";
import { eboekhoudenIntegration } from "./providers/eboekhouden/eboekhoudenIntegration";
import { forgeHostIntegration } from "./providers/forgeHosts";
import { githubIntegration } from "./providers/github";
import { googleSetup } from "./providers/google/client";
import { googleIntegration } from "./providers/google/googleIntegration";
import { INBOX_ID, Inbox, launcherDataDir } from "./providers/inbox";
import { mcpIntegration } from "./providers/mcp/mcpIntegration";
import { standInOnePasswordClient } from "./providers/onepassword/client";
import {
  ONEPASSWORD_ID,
  type OnePasswordBinding,
  onePasswordIntegration,
} from "./providers/onepassword/onepasswordIntegration";
import { sdkOnePasswordClient } from "./providers/onepassword/sdkClient";
import { type OfferingPanels, panelOffersIntegration } from "./providers/panelOffers";
import { standInIntegration } from "./providers/standIn";
import type { IntegrationKeys } from "./secrets";
import { IntegrationsService } from "./service";
import type { CrewModeReach, IntegrationCallAudit } from "./serviceTypes";
import { IntegrationSettingsStore } from "./store";

/**
 * The home's integrations wiring (docs/integrations.md): GitHub over the
 * forge's own sign-in and the gateway's calls through it, Google over its
 * own sign-in in the person's browser, and the MCP servers the person adds,
 * each program a child with the host's environment, below the UI. A new
 * kind is one more binding here. An unpackaged run that names a folder
 * connects the stand-in, which tells an event for each line added there
 * (docs/automation.md, "Events").
 */
export type HomeIntegrations = {
  integrations: IntegrationsService;
  /** The inbox (docs/integrations.md, "The inbox"): the door the person's own programs drop events through. */
  inbox: Inbox;
  /** 1Password service account binding and live linked credential source. */
  onepassword: OnePasswordBinding;
  /** Discord's own asks beside the service's: a row's new token, and which team member is the person. */
  discord: DiscordBinding;
  /** One ask per panel and action at a time (docs/integrations.md, "Panels"). */
  panelAsks: PanelAsks;
  /** Once Secrets exists: move in the Google and MCP keys an earlier version kept outside it, and revoke and forget what an earlier run was still ending, Discord's tokens too. */
  moveKeys: () => Promise<void>;
  /** The panels that offer actions, once they have loaded (docs/integrations.md, "A panel's own actions"). */
  offerPanels: (panels: OfferingPanels) => void;
  /** What runs once the connections kept changed (`IntegrationsServiceOptions.connectionsChanged`), handed over once the crew exists. */
  onConnectionsChanged: (run: () => void) => void;
  /** What runs once anything a row shows changed, such as a pause, its Use on or its key's health. */
  onRowsChanged: (run: () => void) => void;
  /** Which conversations received fenced words, and when, so they go when due. */
  outsideReads: OutsideReads;
};

/** What an integration's ask and a saved attachment reach of the crew. */
export type IntegrationsCrew = Pick<CrewSupervisor, "integrationAsks" | "sessions">;

/** A kept github_write asks on the app's approval card with a reason (`github-write-reason.md`). */
const GITHUB_WRITE_REASON = contractChange("github-write-reason");

function integrationAsksOf(task: Pick<TaskRecord, "delivery"> | undefined): IntegrationAsk[] {
  return (task?.delivery?.writeAsks ?? []).filter((ask) => ask.kind === "integration");
}

export function startHomeIntegrations(options: {
  host: Pick<HostCapabilities, "app" | "openExternal" | "openSignInPage" | "outlookMcpProcess">;
  paths: Pick<AppPaths, "integrationsDir" | "userData">;
  standIns: Pick<
    StandIns,
    "integrationDir" | "inboxLinkDir" | "onepassword" | "onepasswordPromptMs" | "onepasswordDesktop"
  >;
  /** The folder of the app's own task commands, the inbox's among them. */
  axiBinDir: string;
  forgeSignIns: ForgeSignIns;
  /** Secrets, where a sign-in keeps its key (docs/integrations.md, "Keys"). */
  keys: IntegrationKeys;
  /** Whether those keys and the code-host sign-ins are attached yet (`KeysReady`). */
  keysReady?: Pick<KeysReady, "wait" | "end">;
  gateway: GithubGatewayService;
  tasks: Pick<
    TaskService,
    | "delivery"
    | "get"
    | "getMany"
    | "byKey"
    | "graph"
    | "capture"
    | "listLive"
    | "liveOrClosedSinceIds"
    | "note"
    | "projects"
  >;
  /** The decision models, built after the integrations and read only once a call would ask (INF-7339 piece 6). */
  decisions: () => InsideJobModels;
  /** A panel holds words from outside no longer than their kind does. */
  panelOutside: Pick<PanelOutsideData, "noted" | "labelsOf">;
  /** The crew, built after the integrations and read only once an ask comes. */
  crew: () => IntegrationsCrew;
  /** Reads a file of a task on the computer it runs on (`FileRouter.readForTask`), built after the integrations. */
  taskFile: (
    taskId: string,
    path: string,
    most: number,
  ) => Promise<{ name: string; path: string; bytes: Buffer; sha256: string }>;
  /** The delete of words from outside, built after the integrations (`IntegrationsServiceOptions.deleteOutside`). */
  deleteOutside: (label: string) => Promise<unknown>;
  /** This computer's administrator policy (docs/managed-policy.md): MCP servers run here, on the home. */
  policy: {
    home: Pick<ManagedPolicyOwner, "current" | "subscribe">;
    /**
     * The effective policy of work on a computer, null naming the home: the
     * strictest of the home's and that computer's (`taskPolicy`), which a
     * task's integration calls follow.
     */
    on: (deviceId: string | null) => EffectivePolicy;
  };
  /** The accounts at cloud sandbox providers, each a row here. */
  cloud: CloudSandboxes;
  now: () => number;
  emit: CoreEventSink;
  /** Where heard directions can let a write go, for Settings (`directionYeses`). */
  directionYeses?: () => NonNullable<IntegrationPlacesView["directions"]>;
  /** The computer port, read late because it starts after the integrations. */
  port: () => ComputerPort;
  /** The home's sender of the organization's audit events (`OrgTelemetry.audit`, docs/audit-stream.md). */
  audit?: (owner: string, call: IntegrationCallAudit) => void;
  /** Removes every linked Secrets entry owned by a 1Password connection when it disconnects. */
  forgetLinks: (connection: string) => Promise<string[]>;
  /** Points the links a restore brought here at the 1Password connection just made. */
  rejoinLinks: () => Promise<void>;
  /** This computer's name, for words about where 1Password's prompt waits. */
  computerName?: () => string;
  /** Whether a person's own session has a screen (src/main/host/sessionScreen.ts). */
  screen?: () => Promise<boolean>;
  /** Called when 1Password connection state changes so Settings -> Secrets refreshes. */
  onOnePasswordChanged?: () => void;
  /** The crew's mode and the action gate's reviewer, which the one consent check reads. */
  crewMode?: CrewModeReach;
}): HomeIntegrations {
  const { host, paths, standIns, forgeSignIns, gateway: githubGateway, tasks, now } = options;
  // The administrator's MCP limits (docs/managed-policy.md, "MCP servers"):
  // a task's call follows its task's policy, everything else the home's own.
  const mcpPolicy = (caller?: IntegrationCaller): McpPolicy => {
    const effective = options.policy.on(
      caller?.kind === "task" ? (tasks.get(caller.taskId)?.deviceId ?? null) : null,
    );
    return {
      allowedMcpServers: effective.allowedMcpServers,
      deniedMcpTools: effective.deniedMcpTools,
    };
  };
  // Google signs in as the person's own client; a packaged run names none, so
  // a sign-in made with Miko Crew's retired client cannot renew.
  const google = googleSetup({ packaged: host.app.packaged });
  const slackReach = host.app.packaged ? undefined : settingFrom(process.env, "SLACK_URL")?.trim();
  const mollieReach = host.app.packaged
    ? undefined
    : settingFrom(process.env, "MOLLIE_URL")?.trim();
  const rentmanReach = host.app.packaged
    ? undefined
    : settingFrom(process.env, "RENTMAN_URL")?.trim();
  const outlookAuthUrl = host.app.packaged
    ? undefined
    : settingFrom(process.env, "OUTLOOK_AUTH_URL")?.trim();
  const outlookGraphUrl = host.app.packaged
    ? undefined
    : settingFrom(process.env, "OUTLOOK_GRAPH_URL")?.trim();
  const bankStandInUrl = host.app.packaged
    ? undefined
    : settingFrom(process.env, "ENABLE_BANKING_URL")?.trim();
  const clickupStandInUrl = host.app.packaged
    ? undefined
    : settingFrom(process.env, "CLICKUP_URL")?.trim();
  const eboekhoudenStandInUrl = host.app.packaged
    ? undefined
    : settingFrom(process.env, "EBOEKHOUDEN_URL")?.trim();
  const xReach = host.app.packaged ? undefined : settingFrom(process.env, "X_URL")?.trim();
  const discordReach = host.app.packaged
    ? undefined
    : settingFrom(process.env, "DISCORD_URL")?.trim();
  // A binding's own change reaches the service once it exists.
  let integrationsChanged: () => void = () => {};
  let namesHeld: () => string[] = () => [];
  const outsideReads = new OutsideReads(paths.integrationsDir);
  // The inbox (docs/integrations.md, "The inbox"): infinitary-axi's switch
  // and the notes the person's own programs drop with it. The command's
  // link goes into /usr/local/bin, or where an unpackaged run names; a Linux
  // package installs its own in /usr/bin.
  const integrationInbox = new Inbox({
    dir: join(paths.integrationsDir, INBOX_ID),
    dataDir: paths.userData,
    command: join(options.axiBinDir, INFINITARY_COMMAND),
    defaultDataDir: launcherDataDir(
      host.app.platform,
      hostEnv().HOME ?? homedir(),
      hostEnv().XDG_CONFIG_HOME,
    ),
    linkDir: standIns.inboxLinkDir || "/usr/local/bin",
    ...(host.app.packaged && host.app.platform === "linux" ? { installedDir: "/usr/bin" } : {}),
    changed: () => integrationsChanged(),
    now,
  });
  const googleBinding = google
    ? googleIntegration({
        root: paths.integrationsDir,
        keys: options.keys,
        ...google,
        open: async (url, to) => {
          if (!isAllowedOpenExternalUrl(url))
            throw new Error("The Google sign-in page's address was refused.");
          await (host.openSignInPage ? host.openSignInPage(url, to) : host.openExternal(url));
        },
        now,
        changed: () => integrationsChanged(),
        version: host.app.version,
        mcpPolicy,
      })
    : undefined;
  const bankBinding = bankIntegration({
    root: paths.integrationsDir,
    keys: options.keys,
    baseUrl: bankStandInUrl || ENABLE_BANKING_API_URL,
    ...(bankStandInUrl ? { allowLoopbackBaseUrl: true } : {}),
    now,
    changed: () => integrationsChanged(),
  });
  const clickupBinding = clickupIntegration({
    root: paths.integrationsDir,
    keys: options.keys,
    ...(clickupStandInUrl ? { baseUrl: clickupStandInUrl, allowLoopbackBaseUrl: true } : {}),
    localFile: options.taskFile,
    namesHeld: () => namesHeld(),
    now,
    changed: () => integrationsChanged(),
  });
  const eboekhoudenBinding = eboekhoudenIntegration({
    root: paths.integrationsDir,
    keys: options.keys,
    baseUrl: eboekhoudenStandInUrl || EBOEKHOUDEN_API_URL,
    ...(eboekhoudenStandInUrl ? { allowLoopbackBaseUrl: true } : {}),
    now,
    changed: () => integrationsChanged(),
  });
  const mcpBinding = mcpIntegration({
    root: paths.integrationsDir,
    env: () => hostEnv(),
    belowUi: (file, args) => atUtilityQos(file, args),
    cwd: () => hostEnv().HOME ?? homedir(),
    version: host.app.version,
    changed: () => integrationsChanged(),
    keys: options.keys,
    open: async (url: string, to: SignInReturnTo) => {
      if (!isAllowedOpenExternalUrl(url))
        throw new Error("The server's sign-in page's address was refused.");
      await (host.openSignInPage ? host.openSignInPage(url, to) : host.openExternal(url));
    },
    now,
    restrictLoopback: () => options.policy.home.current().effective.restrictLoopbackMcp === true,
    mcpPolicy,
    // An unpackaged run may name a stand-in Slack, Mollie or Rentman, reached in its place.
    ...(slackReach ? { slackReach } : {}),
    ...(mollieReach ? { mollieReach } : {}),
    ...(rentmanReach ? { rentmanReach } : {}),
    ...(host.outlookMcpProcess ? { outlookProcess: host.outlookMcpProcess } : {}),
    ...(outlookAuthUrl ? { outlookAuthUrl } : {}),
    ...(outlookGraphUrl ? { outlookGraphUrl } : {}),
    ...(xReach ? { xReach } : {}),
  });
  const discordBinding = discordIntegration({
    root: paths.integrationsDir,
    keys: options.keys,
    now,
    changed: () => integrationsChanged(),
    version: host.app.version,
    // An unpackaged run may name a stand-in Discord, reached in Discord's place.
    ...(discordReach ? { reach: discordReach } : {}),
  });
  options.policy.home.subscribe(() => {
    void mcpBinding.policyChanged();
    integrationsChanged();
  });
  const integrationSettings = new IntegrationSettingsStore(paths.integrationsDir);
  const onePasswordBinding = onePasswordIntegration({
    root: paths.integrationsDir,
    keys: options.keys,
    client: standIns.onepassword
      ? standInOnePasswordClient(standIns.onepassword)
      : sdkOnePasswordClient(host.app.version),
    desktopClient: standIns.onepassword
      ? standInOnePasswordClient(standIns.onepassword, "desktop")
      : sdkOnePasswordClient(host.app.version, "desktop"),
    ...(options.computerName ? { computerName: options.computerName } : {}),
    ...(options.screen ? { screen: options.screen } : {}),
    ...(standIns.onepassword
      ? { desktopState: () => standIns.onepasswordDesktop ?? ("available" as const) }
      : {}),
    ...(standIns.onepassword && standIns.onepasswordPromptMs
      ? { promptMs: standIns.onepasswordPromptMs }
      : {}),
    connectionRef: () => integrationSettings.connections()[ONEPASSWORD_ID]?.ref,
    isPaused: () => integrationSettings.read()[ONEPASSWORD_ID]?.paused === true,
    forgetLinks: options.forgetLinks,
    rejoinLinks: options.rejoinLinks,
    changed: () => {
      integrationsChanged();
      options.onOnePasswordChanged?.();
    },
    now,
  });
  // The inbox's switch is its connection's pause (INF-1567): off, its door refuses.
  integrationInbox.pausedThrough(() => integrationSettings.read()[INBOX_ID]?.paused === true);
  const panelAsks = new PanelAsks(paths.integrationsDir);
  let offering: OfferingPanels | undefined;
  // Set once the crew exists: a sign-in's check can change connections before it does.
  let connectionsChanged: (() => void) | undefined;
  let rowsChanged: (() => void) | undefined;
  const integrations: IntegrationsService = new IntegrationsService({
    bindings: [
      githubIntegration({
        signIns: forgeSignIns,
        gateway: integrationGateway(githubGateway),
        now,
      }),
      ...SERVER_INTEGRATION_KINDS.map((kind) =>
        forgeHostIntegration(kind, {
          signIns: forgeSignIns,
          gateway: (forgeHost) => integrationGateway(githubGateway, forgeHost),
        }),
      ),
      ...(googleBinding ? [googleBinding] : []),
      bankBinding,
      clickupBinding,
      eboekhoudenBinding,
      mcpBinding,
      onePasswordBinding,
      discordBinding,
      ...(options.cloud.supported
        ? [
            cloudIntegration({
              sandboxes: options.cloud,
              projectName: (id) => tasks.projects.get(id)?.name,
              changed: () => integrationsChanged(),
            }),
          ]
        : []),
      panelOffersIntegration({
        panels: () => offering,
        // What a panel read may come back in its answers, so they go when the shortest-kept of it does.
        keptFor: (panel) => {
          const labels = options.panelOutside.labelsOf(`yours:${panel}`);
          return integrations
            .kept()
            .filter((kind) => labels.includes(kind.label))
            .sort((a, b) => a.days - b.days)[0];
        },
      }),
      integrationInbox.binding(),
      ...(standIns.integrationDir ? [standInIntegration({ dir: standIns.integrationDir })] : []),
    ],
    store: integrationSettings,
    ...(options.keysReady ? { keysReady: options.keysReady } : {}),
    mcpPolicy,
    // The first mate's calls are its own, a task's its task's, and a panel's by the panel's key.
    ...(options.audit
      ? {
          audit: (caller: IntegrationCaller, call: IntegrationCallAudit) =>
            options.audit?.(
              caller.kind === "task"
                ? caller.taskId
                : caller.kind === "firstmate"
                  ? FIRSTMATE_USAGE_TASK_ID
                  : `panel:${caller.panel.key}`,
              call,
            ),
        }
      : {}),
    asks: {
      keep: (taskId, ask, replaces) => tasks.delivery.keepWriteAsk(taskId, ask, replaces),
      present: (taskId, ask) => options.crew().integrationAsks.askIntegration(taskId, ask),
      keepForFirstmate: (ask, replaces) =>
        options.crew().integrationAsks.askIntegrationForFirstmate(ask, replaces),
      // One ask per panel and action at a time (docs/integrations.md, "Panels").
      keepForPanel: (ask) => {
        const held = ask.panel
          ? panelAsks.held(ask.panel.key, ask.integration, ask.action)
          : undefined;
        if (held) return { held: held.state };
        const kept = options.crew().integrationAsks.askIntegrationForPanel(ask);
        panelAsks.asking(kept.ask, kept.card);
        return { card: kept.card };
      },
      take: (taskId, askId) => tasks.delivery.takeWriteAsk(taskId, askId, askId),
      record: (taskId, askId, outcome, given) =>
        tasks.delivery.recordWriteAskOutcome(taskId, askId, outcome, given),
      past: (taskId, since) => {
        const own = tasks.get(taskId);
        const others = own?.projectId
          ? tasks
              .getMany(tasks.liveOrClosedSinceIds(since))
              .filter((task) => task.id !== taskId && task.projectId === own.projectId)
          : [];
        return { own: integrationAsksOf(own), others: others.map(integrationAsksOf) };
      },
      // Allow for the rest of this task lives on the task's record (INF-2993).
      allow: (taskId, allowance) => tasks.delivery.allowIntegration(taskId, allowance),
      // Read across the tasks doing the same work (INF-8232 part 3).
      allowances: (taskId) => sameWorkAllowances(tasks, taskId),
      // A close drops them, as it drops the task's yeses.
      declines: (taskId) => tasks.get(taskId)?.delivery?.integrationDeclines ?? [],
    },
    reads: outsideReads,
    // A panel holds words from outside no longer than their kind does.
    panelReads: (panel, label, at) => options.panelOutside.noted(panel, label, at),
    // A file a call saves (a Gmail attachment, an MCP tool's picture) lands in the calling task's hand-over folder, wherever it runs.
    files: {
      refusal: (taskId) => options.crew().sessions.outsideFileRefusal(taskId),
      save: (taskId, name, bytes) => options.crew().sessions.saveOutsideFile(taskId, name, bytes),
    },
    // Use on reads a task's project (docs/integrations.md, "Use on").
    projectOf: (taskId) => tasks.get(taskId)?.projectId ?? null,
    shapeOf: (taskId) => tasks.get(taskId)?.shape,
    // An unsafe data reader's calls follow its own rule (docs/agents-reach.md).
    readers: {
      is: (taskId) => tasks.get(taskId)?.shape?.unsafe_data_reader === true,
      holds: (taskId, what) => tasks.delivery.markReaderHolds(taskId, what),
    },
    deleteOutside: (label) => options.deleteOutside(label),
    // A decision model may place a call inside a job the captain allowed (INF-7339 piece 6).
    jobs: {
      models: () => options.decisions(),
      note: (taskId, text, as) =>
        tasks.note(taskId, text, { news: as?.news ?? false, feed: true, actor: "host" }),
    },
    // Settings lists each open task's yeses by task (INF-7339 piece 2).
    openAllowances: () =>
      tasks.listLive().flatMap((record) => {
        const allowances = sameWorkAllowances(tasks, record.id);
        return allowances.length
          ? [
              {
                task: record.id,
                ...(record.key ? { key: record.key } : {}),
                title: record.title,
                allowances,
              },
            ]
          : [];
      }),
    ...(options.directionYeses ? { directionYeses: options.directionYeses } : {}),
    ...(options.crewMode ? { crew: options.crewMode } : {}),
    now,
    push: (view) => {
      options.emit("miko:integrations", view);
      rowsChanged?.();
    },
    ruleChanged: () => options.crew().integrationAsks.redrawQuestions(),
    pausedChanged: (id) => {
      // A paused 1Password hides the shared vaults at once and ends uses waiting on them.
      if (id === ONEPASSWORD_ID) options.onOnePasswordChanged?.();
    },
    connectionsChanged: () => connectionsChanged?.(),
  });
  integrationsChanged = () => integrations.changed();
  namesHeld = () => integrations.view().integrations.map((row) => row.name);
  githubGateway.handKeptWritesTo(
    keptWriteHand(integrations, (taskId) =>
      options
        .port()
        .at(tasks.get(taskId)?.deviceId ?? null)
        .supports(GITHUB_WRITE_REASON),
    ),
  );
  return {
    integrations,
    inbox: integrationInbox,
    onepassword: onePasswordBinding,
    discord: discordBinding,
    panelAsks,
    outsideReads,
    offerPanels: (panels) => {
      offering = panels;
      integrationsChanged();
    },
    onConnectionsChanged: (run) => {
      connectionsChanged = run;
    },
    onRowsChanged: (run) => {
      rowsChanged = run;
    },
    moveKeys: async () => {
      await Promise.all([
        googleBinding?.moveKeys(),
        mcpBinding.moveKeys(),
        discordBinding.moveKeys(),
      ]);
    },
  };
}
