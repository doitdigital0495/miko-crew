import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { ACTIONS, type ActionActor, type ActionName } from "@shared/actions";
import { APP_FOLLOW_ONLY } from "@shared/appFollow";
import { cardStackVersion } from "@shared/cardStackVersion";
import type { Card } from "@shared/cards";
import { isCustomApiProvider } from "@shared/customApi";
import { computerPresenceOf } from "@shared/devices";
import { isFeedbackRequest } from "@shared/feedback";
import { forgeOf } from "@shared/forge";
import * as m from "@shared/i18n/messages.generated";
import {
  type CoreInvokeChannel,
  HOME_CAPABILITIES,
  type InvokeRequest,
  type InvokeResponse,
  invokeContract,
  isWorkInvokeChannel,
  PROTOCOL_VERSION,
  parseInvokeRequest,
  type WorkInvokeChannel,
} from "@shared/ipc";
import { refusalUnless, refuseUnless } from "@shared/managedPolicy";
import { OWN_WINDOW_WORDS } from "@shared/ownWindow";
import { panelSettingsNow } from "@shared/panelSettings";
import { type PanelRead, panelNamed } from "@shared/panelSignIns";
import { type AuthPromptView, providerServesRole } from "@shared/providers";
import { releaseNoteToShow } from "@shared/releaseTracking";
import type { RemoteLoginRefusedAnswer } from "@shared/remoteLogin";
import { opensPullRequest, repoRemovalRefusal } from "@shared/repos";
import { resolveTakingWork } from "@shared/workComputer";
import { WORK_SETUP_ONLY } from "@shared/workSetup";
import { asAView, askedFromAView, askingViewLists } from "./askedFromAView";
import { seatTool } from "./axi/appToolWords";
import { batchesViewOf } from "./batches/viewSources";
import { browserPolicyResult, withoutBrowserAttachment } from "./browser/browserPolicy";
import { type BrowserViewer, BrowserViews } from "./browser/browserViews";
import { callCapabilities } from "./call/calls";
import { prepareComposerTurn } from "./composerTurn";
import { CONTRACT_CHANGES, contractChange } from "./connection/contractChanges";
import type { CoreServices } from "./coreServices";
import { isCaptainInput } from "./devices/captainPlaces";
import { RemoteLoginRefusedError } from "./devices/remoteLogin";
import { accountHandlers } from "./dispatcher/accountHandlers";
import { createActionTrail } from "./dispatcher/actionTrail";
import { appearanceHandlers } from "./dispatcher/appearanceHandlers";
import { automationHandlers } from "./dispatcher/automationHandlers";
import { batchNameFiles, saveWithBatchName } from "./dispatcher/batchNameSave";
import { browserHandlers, NO_TASK_BROWSERS } from "./dispatcher/browserHandlers";
import { cardMediaHandlers } from "./dispatcher/cardMedia";
import {
  type CoreHandlers,
  catalogLines,
  createCatalogDispatch,
} from "./dispatcher/catalogDispatch";
import { ChangeLines } from "./dispatcher/changeLines";
import { crewGroupingHandlers } from "./dispatcher/crewGroupingHandlers";
import { deviceReachHandlers } from "./dispatcher/deviceReachHandlers";
import { deviceSwitchHandlers } from "./dispatcher/deviceSwitchHandlers";
import { dictationHandlers } from "./dispatcher/dictationHandlers";
import { integrationHandlers } from "./dispatcher/integrationHandlers";
import { knowledgeHandlers } from "./dispatcher/knowledgeHandlers";
import { localYesHandlers } from "./dispatcher/localYesHandlers";
import {
  answerBrowserFrames,
  answerBrowserPush,
  pairedBrowserHandlers,
} from "./dispatcher/pairedBrowserHandlers";
import { pluginHandlers } from "./dispatcher/pluginHandlers";
import { saveFollowingFolder } from "./dispatcher/projectFolder";
import { projectHandlers } from "./dispatcher/projectHandlers";
import { moveRepositories } from "./dispatcher/repositoryMove";
import { resetHandlers } from "./dispatcher/resetHandlers";
import { signInActionHandlers } from "./dispatcher/signInActions";
import { starHandlers } from "./dispatcher/starHandlers";
import type { CoreEventSink } from "./events";
import { blockedProjectError, SignInRequiredError, signInRefusal } from "./forge";
import {
  configureWithAccount,
  setupWithAccount,
  withMovedAccount,
} from "./forge/projectAccountChoice";
import { homeMoveHandlers } from "./homeMove/handlers";
import type { OutgoingHomeMove } from "./homeMove/outgoing";
import { setAsideHandlers } from "./homeMove/setAsideHome";
import type { HostCapabilities } from "./host";
import { isAllowedOpenExternalUrl } from "./openExternal";
import { CardChoiceUnavailableError } from "./orchestrator/cardActions";
import { withPlaceQuestion } from "./orchestrator/placeQuestion";
import { projectFilterOf } from "./orchestrator/projectFilter";
import { removeOverflowFiles } from "./overflow";
import { type OwnWindow, START_AT_LOGIN_ANSWER_MS } from "./ownWindow";
import { answerPhoneAsk, isPhoneAsk, phoneOnly } from "./phoneAsks";
import type { CustomApiFileSource } from "./pi/customApiFileSource";
import type { AuthInteractionBridge } from "./pi/piAuth";
import { releaseNotesView } from "./releaseNotes/shown";
import { secretsHandlers } from "./secrets/handlers";
import { plainSettingsChannels } from "./settingsChannels";
import type { SignInReturns } from "./signInReturns";
import { SilencesHeard } from "./silence/heard";
import { standbyHandlers } from "./standby/handlers";
import type { Standbys } from "./standby/wiring";
import { readStartAtLogin, recordStartAtLogin } from "./storage/startAtLoginRecord";
import { DeviceTailscaleHub } from "./tailscale/deviceTailscale";
import { ProjectKeyRefusal } from "./tasks/projectKey";
import { recentFeed } from "./tasks/taskFeed";
import { taskRowChannels } from "./tasks/taskRowChannels";
import { dispatcherHomeUpdates } from "./update/homeUpdateWiring";
import { createUpdateHold } from "./update/updateHold";
import { homeViewWindows, pickerAt, type ViewWindows } from "./viewWindows";
import { firstCommitNotSignedLine } from "./workspace/firstCommit";
import { projectRefused } from "./workspace/forgeAuth";
import { projectPageFile } from "./workspace/projectPage";

/**
 * Who asks the core: the captain or Firstmate (`ActionActor`), or a paired
 * computer that runs work, about a conversation it holds for this home
 * (src/shared/work.ts). Only the connection stamps a device, from the
 * pairing its socket proved.
 */
export type CoreActor = ActionActor | { kind: "device"; deviceId: string };

/** A Crewmate tab read answered with the lines from the first one that moved (`crewmate-transcript-tails.md`). */
const CREWMATE_TRANSCRIPT_TAILS = contractChange("crewmate-transcript-tails");

/**
 * Remote Login refusals always carry their typed kind and lines; other failures reject.
 * `uncertain` goes only to a caller that sent a field of the same contract change
 * (`joined-ubuntu-update`), since an older view's strict reader refuses it.
 */
async function refusalAsAnswer<T>(
  run: () => Promise<T>,
  readsUncertain = false,
): Promise<T | RemoteLoginRefusedAnswer> {
  try {
    return await run();
  } catch (caught) {
    if (caught instanceof RemoteLoginRefusedError)
      return {
        refused: caught.refusal,
        lines: [...caught.lines],
        ...(readsUncertain && caught.uncertain ? { uncertain: true as const } : {}),
      };
    throw caught;
  }
}

/**
 * The core's inbound side (daemon study D1): one transport-agnostic entry
 * point for every `surface: "core"` channel in the contract.
 *
 * `dispatch(channel, rawArgs, actor)` takes UNVALIDATED args and zod-parses them
 * itself, so validation belongs to the protocol rather than to whichever
 * adapter happens to carry it. The desktop adapter (src/main/ipc/index.ts)
 * stamps captain; Firstmate's app tools supply its code-stamped wake and
 * named action; the connection stamps the device that asks a work request.
 * Older core clients default to captain. A work request (`reach: "work"`)
 * is answered only for a device, and a device is answered nothing else.
 */
export type CoreDispatch = <C extends CoreInvokeChannel>(
  channel: C,
  rawArgs: unknown,
  actor?: CoreActor,
  /**
   * Who asked, when pictures can go back to it: the window or the
   * connection that asks to watch a task's browser (`BrowserViews`).
   */
  viewer?: BrowserViewer,
) => Promise<InvokeResponse<C>>;

/**
 * The requests that need to know who watches: the pictures go to it alone.
 * Only a window asks them, so `infinitary-axi` reaches none (`commandReaches`).
 */
export const VIEWER_CHANNELS: ReadonlySet<CoreInvokeChannel> = new Set<CoreInvokeChannel>([
  "miko:browser:watch",
  "miko:browser:unwatch",
  "miko:browser:size",
  // This computer's window, named by its own connection: it says it is
  // open, and holds the crew's saved work while it installs an update.
  "miko:own-window:here",
  "miko:update:hold",
  // It says whether it holds words not yet sent, on that same connection.
  "miko:own-window:unsent-words",
  // A Copy value's value goes to the window that was asked to write it, alone.
  "miko:own-window:secret-copy",
  // A window in a program of its own, named by its connection, says whether it is in front
  // and whether someone is at its computer.
  "miko:window:front",
  "miko:window:someone-here",
  // A call is the window's that started it: its voice and state go back there alone.
  "miko:call:start",
  "miko:call:audio",
  "miko:call:card",
  "miko:call:moved",
  "miko:call:output",
  "miko:call:end",
  // A paired browser's frames are its own: its key, and the mounts it made (docs/browser-door.md, "Frames").
  "miko:browsers:frame-mount",
  "miko:browsers:frame-unmount",
  // Its notifications too: the subscription is the asking browser's (docs/browser-door.md, "Notifications").
  "miko:browsers:push-key",
  "miko:browsers:push",
]);

/** A request that names the window asking it, asked by something that is not a window. */
const OWN_WINDOW_ONLY = "Only this computer's own window asks this of its first mate.";

/** Whether a window is in front or someone is at its computer, said by something that is not a window. */
// i18n-exempt: an error for a caller that is not a window, never shown
const WINDOW_ONLY = "Only a window says whether it is in front or someone is at its computer.";
// i18n-exempt: a refusal only a hand-made call meets; a window's own connection names it
const CALL_WINDOW_ONLY = "Only a window holds a call: it plays the voice and hears the microphone.";

function refuse(words: string): () => never {
  return () => {
    throw new Error(words);
  };
}

export type CoreDispatcherOptions = {
  services: CoreServices;
  host: HostCapabilities;
  emit: CoreEventSink;
  /** The first mate's change recorded: its operation, its catalog line, and what it says. */
  onActionRecorded?: (id: string, action: ActionName, value: Record<string, unknown>) => void;
  /** The waiting sign-ins another computer may hand a browser's return to (`startCore`). */
  signInReturns?: SignInReturns;
  /**
   * This computer's window, for a first mate a command started: what only a
   * program in the person's session can do is asked of it (`OwnWindow`).
   * Absent for a first mate that runs in the window's own program.
   */
  ownWindow?: OwnWindow;
  /** Moving the first mate to another computer (`OutgoingHomeMove`); refused when absent. */
  homeMove?: OutgoingHomeMove;
  /** The live copies on other computers (docs/devices.md, "Keeping a copy on another computer"). */
  standbys?: () => Standbys | undefined;
  /** The connection file this computer reads custom connections from; refused when absent. */
  customApiFile?: CustomApiFileSource;
  /** The windows the first mate asks; a test hands its own. */
  viewWindows?: ViewWindows;
};

export function createCoreDispatcher(options: CoreDispatcherOptions): CoreDispatch {
  const { services, host, emit, ownWindow } = options;
  const policyNow = () => services.policy.current().effective;
  const withoutDisabledBrowser = <
    T extends Parameters<typeof withoutBrowserAttachment>[0] & { taskId?: string | undefined },
  >(
    card: T,
  ): T =>
    card.taskId && services.browserDisabled?.(card.taskId) ? withoutBrowserAttachment(card) : card;
  /** An open card as the captain's screens draw it. */
  const drawn = (card: Card): Card =>
    withPlaceQuestion(withoutDisabledBrowser(card), services.tasks);
  const browserViews = new BrowserViews(() => services.browsers);
  const customApiFile = () => {
    if (!options.customApiFile) throw new Error("This computer reads no connection file.");
    return options.customApiFile;
  };
  /** The windows the first mate asks their own Settings (`./viewWindows.ts`). */
  const viewWindows = options.viewWindows ?? homeViewWindows(services.workDevices);
  if (services.browserData) services.browserData.filePicker = pickerAt(viewWindows);
  /** Built-in Tailscale controls across the home and every connected desktop computer. */
  const deviceTailscale = new DeviceTailscaleHub({
    devices: () => services.devices.list(),
    home: services.tailscale,
    work: services.workDevices,
    hasView: (deviceId) => services.workDevices.controlling(deviceId),
    viewWindows,
    emit,
  });
  services.devices?.subscribe?.(() => deviceTailscale.devicesChanged());
  const silencesHeard = new SilencesHeard({
    nameOf: (deviceId) => services.devices.list().find((device) => device.id === deviceId)?.name,
    broadcastEvent: services.broadcastEvent,
  });
  services.workDevices?.onViewDevice?.(() => deviceTailscale.devicesChanged());
  services.workDevices?.onWorkDevice?.(() => deviceTailscale.devicesChanged());
  // A command's own entry wins even when a window is beside it. Only a
  // run without a service manager needs that window's native login item.
  const startAtLogin = async (set?: boolean): Promise<boolean> => {
    const entry = host.presence.commandLogin;
    if (entry) {
      if (set !== undefined && set !== entry.get()) await entry.set(set);
      return entry.get();
    }
    if (!ownWindow) {
      if (set !== undefined) host.presence.setStartAtLogin(set);
      return host.presence.getStartAtLogin();
    }
    if (ownWindow.open())
      return (
        await ownWindow.ask(
          { kind: "start-at-login", ...(set === undefined ? {} : { set }) },
          { ms: START_AT_LOGIN_ANSWER_MS, words: m.settingsStartAtLoginUnanswered() },
        )
      ).enabled;
    const remembered = readStartAtLogin(services.paths.userData) ?? false;
    if (set !== undefined && set !== remembered) throw new Error(OWN_WINDOW_WORDS.noWindowForLogin);
    return remembered;
  };
  // The crew's work held saved while this computer's window installs an update.
  const updateHold = createUpdateHold(
    {
      save: (saveOptions) => services.supervisor.updates.saveForUpdate(saveOptions),
      release: () => services.supervisor.updates.releaseUpdate(),
      resuming: () => services.supervisor.updates.resumingAfterUpdate(),
    },
    () => host.relaunch?.(),
  );

  /**
   * What the Scheduler says of a change to a rule this dispatcher runs: the
   * words of its trail, in place of a feed line of the Scheduler's own
   * (docs/automation.md, "Where it shows"). Each catalog change has its own,
   * since two may run at once (`dispatcher/changeLines.ts`).
   */
  const automation = new AsyncLocalStorage<{ said?: string }>();
  const say = (text: string) => {
    const change = automation.getStore();
    if (change) change.said = text;
  };

  /**
   * Pending login prompts: the auth bridge parks a resolver here while the
   * client collects the user's answer.
   */
  const pendingAuthPrompts = new Map<
    string,
    { resolve: (value: string) => void; reject: (error: Error) => void }
  >();

  /** Each sign-in still running, stopped together by `miko:auth:cancel`. */
  const signInsRunning = new Set<AbortController>();
  const stoppable = async <T>(work: (bridge: AuthInteractionBridge) => Promise<T>): Promise<T> => {
    const controller = new AbortController();
    signInsRunning.add(controller);
    try {
      return await work({ ...authBridge, signal: controller.signal });
    } finally {
      signInsRunning.delete(controller);
    }
  };

  // Sign-in interactions relayed to whoever is attached; secrets never cross.
  const authBridge: AuthInteractionBridge = {
    prompt: (prompt) =>
      new Promise<string>((resolve, reject) => {
        const promptId = prompt.promptId || randomUUID();
        pendingAuthPrompts.set(promptId, { resolve, reject });
        const view: AuthPromptView = { ...prompt, promptId };
        emit("miko:auth:prompt", view);
      }),
    notify: (notice) => emit("miko:auth:notice", notice),
    openExternal: async (url) => {
      // Pi's OAuth urls are provider https endpoints (Codex is
      // auth.openai.com). Loopback http is for local callback pages.
      // A silent drop used to leave Connect stuck on Connecting...
      if (!isAllowedOpenExternalUrl(url)) {
        throw new Error("Could not open the sign-in page.");
      }
      await host.openExternal(url);
    },
  };

  const accounts = accountHandlers(services);
  const signInActions = signInActionHandlers(services, {
    stoppable,
    reapplyCustomFile: () => options.customApiFile?.reapply(),
  });
  const flowBridge = {
    answer: (promptId: string, value: string | null) => {
      const pending = pendingAuthPrompts.get(promptId);
      if (pending) {
        pendingAuthPrompts.delete(promptId);
        if (value === null) {
          pending.reject(new Error("Sign in cancelled"));
        } else {
          pending.resolve(value);
        }
      }
      return { ok: true as const };
    },
    cancel: () => {
      for (const controller of signInsRunning) controller.abort();
      for (const [promptId, pending] of pendingAuthPrompts) {
        pendingAuthPrompts.delete(promptId);
        pending.reject(new Error("Sign in cancelled"));
      }
      return { ok: true as const };
    },
  };
  const replyAuthPrompt = async (promptId: string, value: string | null, signInId?: string) => {
    const computer = services.computerPort.forSignIn(signInId);
    if (!computer) throw new Error("That sign-in is no longer running.");
    return computer.signIns.answer(promptId, value, flowBridge, signInId);
  };
  const cancelAuth = async (signInId?: string) => {
    const computer = services.computerPort.forSignIn(signInId);
    if (!computer) return { ok: true as const };
    return computer.signIns.cancel(flowBridge, signInId);
  };
  // A panel's or a card's read names each Claude account as `v_feed_v1` does,
  // from the newest reading's names (`panel-read-names.md`).
  const namedFor = <T>(read: PanelRead | undefined, value: T): T =>
    read?.panel ? panelNamed(value, services.quota.latest()?.panelSignInNames ?? []) : value;

  const handlers: CoreHandlers = {
    "miko:app:healthcheck": () => ({
      ok: true as const,
      version: host.app.version,
      platform: host.app.platform,
      protocolVersion: PROTOCOL_VERSION,
      capabilities: [...HOME_CAPABILITIES],
      changes: [...CONTRACT_CHANGES.names],
    }),
    "miko:converse": async (turn) => {
      // Acceptance (including thread replies) stamps first-run state inside Firstmate.
      const projectFilter = projectFilterOf(turn, services.captainPlaces.fromPhone());
      const captainPlace = services.captainPlaces.place();
      await services.firstmate.converse({
        ...prepareComposerTurn(turn, services.captainPlaces.sourceComputer()),
        projectFilter,
        ...(captainPlace ? { captainPlace } : {}),
      });
      return { ok: true as const };
    },
    "miko:conversation:take-back": ({ askId }) => services.firstmate.takeBack(askId),
    "miko:conversation:last-turn": () => services.tasks.capture.lastTurn(),
    "miko:conversation:thread": (request) => services.tasks.capture.conversation(request),
    "miko:pictures:sent": (owner, number) => services.tasks.capture.sentPicture(owner, number),
    "miko:conversation:state": () => ({
      busy: services.firstmate.isBusy(),
      turn: services.firstmate.stop.offer.read(),
    }),
    "miko:firstmate:interrupt": async ({ turnId }) => ({
      outcome: await services.firstmate.stop.interrupt(turnId),
    }),
    "miko:firstmate:try-again": ({ askId }) => ({
      outcome: services.firstmate.stop.tryAgain(askId) ? "trying" : "gone",
    }),
    "miko:task:abort": async (taskId) => {
      await services.supervisor.sessions.abort(taskId);
      return { ok: true as const };
    },
    // The Crewmate tab's composer: the captain's own line, and his ⌃C or Stop.
    // A /feedback line goes to the first mate as a feedback request about this
    // task, never to its crewmate (docs/feedback.md, "Where it starts").
    "miko:task:steer": async (taskId, text, more) => {
      if (!isFeedbackRequest(text))
        return services.supervisor.steer.steerFromCrewmateTab(taskId, text, more);
      const { images, files, attachedFiles } = more ?? {};
      const captainPlace = services.captainPlaces.place();
      await services.firstmate.converse({
        ...prepareComposerTurn(
          { text, taskId, images, files, attachedFiles },
          services.captainPlaces.sourceComputer(),
        ),
        ...(captainPlace ? { captainPlace } : {}),
      });
      return { ok: true as const };
    },
    "miko:task:interrupt": (taskId) => services.supervisor.steer.interruptFromCrewmateTab(taskId),

    ...taskRowChannels(() => services.supervisor.hostOps, services.tasks),
    "miko:task:close-done": (taskId) => services.supervisor.hostOps.closeDoneFromRecord(taskId),

    "miko:task:delete": async (taskId) => {
      // Behaves like discard (task-system P0): the worktree goes, the
      // record closes as discarded, its session stays (D2).
      await services.supervisor.settling.settle.requestDiscard(taskId);
      return { ok: true as const };
    },
    // A started task's move to another computer (docs/helper.md) or model (docs/task-record.md).
    "miko:task:move-options": (taskId) => services.supervisor.moves.moveOptions(taskId),
    "miko:task:switch-model": (taskId, to) => services.supervisor.moves.switchModel(taskId, to),
    "miko:task:switch-options": (taskId) => services.supervisor.moves.switchOptions(taskId),
    "miko:task:switch-effort": async (taskId, to) =>
      services.supervisor.moves.switchEffort(taskId, to),
    "miko:task:move": async (taskId, to, options) => {
      const done =
        to === null
          ? await services.supervisor.moves.cancelComputerMove(taskId, "captain")
          : await services.supervisor.moves.requestComputerMove(
              taskId,
              to,
              "captain",
              [],
              options?.leaveBehind === true,
            );
      return done.ok
        ? { ok: true as const, text: done.text }
        : { ok: false as const, text: done.text };
    },
    "miko:repos:list": () => services.repos.list(),

    "miko:repos:setup": async (spec, accounts) => {
      try {
        const result = await setupWithAccount(services, spec);
        if (result.repo.kind === "personal")
          throw new Error("Your personal workspace is already managed and cannot be added here.");
        if (result.firstCommitNotSigned)
          services.broadcastEvent({
            type: "firstmate_note",
            ...firstCommitNotSignedLine(result.repo.name, result.firstCommitNotSigned),
          });
        if (result.created) {
          await services.projectContributions.discover(result.repo.id).catch((error: unknown) => {
            services.broadcastEvent({
              type: "firstmate_note",
              text: `Could not read contribution settings: ${error instanceof Error ? error.message : String(error)}`,
            });
          });
        }
        if (result.created && spec.project) services.tasks.invalidatePresentation("projects"); // the board's project names its repositories
        const projectId =
          result.created && !spec.project
            ? services.repos.projectOf(result.repo.id)?.id
            : undefined;
        const accountAccessFailed = [];
        if (projectId && accounts)
          for (const account of accounts) {
            try {
              await services.computerPort.at(account.deviceId ?? null).signIns.set({
                kind: "allow-new-project",
                accountId: account.accountId,
                projectId,
              });
            } catch {
              accountAccessFailed.push(account);
            }
          }
        return {
          ...result,
          repo: services.repos.get(result.repo.id) ?? result.repo,
          ...(accountAccessFailed.length ? { accountAccessFailed } : {}),
        };
      } catch (caught) {
        // A refused task key is checked before any clone, so it is never a sign-in.
        if (spec.kind === "clone" && !(caught instanceof ProjectKeyRefusal)) {
          const where = forgeOf(spec.origin, services.forges.knownHosts());
          // A host the app signs in to: github.com, or one on the person's
          // own server it knows (or knows by its name, a `.ghe.com` host).
          const name = where.host ? services.forges.nameOf(where.host) : undefined;
          if (where.host && name && !services.forges.isSignedIn(where.host))
            throw new SignInRequiredError(
              `${name} did not let this app add ${where.name ?? "this project"}. Sign in to ${name} at the top of this tab, then try again.`,
              signInRefusal({
                host: where.host,
                name,
                context: `${where.name ?? "This project"} could not be cloned. Sign in, then try again.`,
              }),
            );
          if (projectRefused(spec.origin, caught, services.forges.knownHosts())) {
            const block = await services.homeForges.projectBlock(spec.origin, {
              ...(spec.forgeAccount ? { account: spec.forgeAccount } : {}),
            });
            if (block) throw blockedProjectError(block, where.name ?? "This project");
          }
        }
        throw caught;
      }
    },
    "miko:repos:removal": (repoId) => ({
      tasks: services.supervisor.facts.activeTasksOnRepo(repoId),
    }),

    "miko:repos:remove": async (repoId) => {
      const repo = services.repos.get(repoId);
      if (!repo) throw new Error("That project is not here. It may already be removed.");
      const tasks = services.supervisor.facts.activeTasksOnRepo(repo.id);
      if (tasks.length > 0) throw new Error(repoRemovalRefusal(repo.name, tasks));
      await services.projectContributions.clearPushAddress(repo.id);
      services.repos.unregister(repo.id);
      services.tasks.invalidatePresentation("projects"); // its project may hold one fewer, or take its last one's name
      return { id: repo.id, name: repo.name };
    },
    "miko:repos:move": (repoIds, target, expected) =>
      moveRepositories(services, repoIds, target, expected),
    "miko:repos:batch-answer": (repoId, answer) => services.batches.answerOrThrow(repoId, answer),
    "miko:repos:batch-control": (repoId, control, wake?: boolean) =>
      services.batches.controlOrThrow(repoId, control, wake),
    "miko:batches:list": () => batchesViewOf(services),
    "miko:repos:configure": async (repoId, changes) => {
      if (changes.contributionDestination !== undefined) {
        const { contributionDestination, ...rest } = changes;
        const updated = await services.projectContributions.choose(
          repoId,
          contributionDestination,
          false,
        );
        if (Object.keys(rest).length === 0) return updated;
        changes = rest;
      }
      try {
        const before = services.repos.get(repoId);
        changes = await withMovedAccount(services, before, changes);
        await services.repos.checkDetails(repoId, changes);
        const current = services.repos.get(repoId);
        if (
          opensPullRequest(changes.delivery ?? current?.delivery) &&
          !(changes.origin === undefined ? current?.origin : changes.origin)
        )
          throw new Error(
            "This project is kept on this computer. Approve where it lives before choosing pull requests.",
          );
        if (changes.origin !== undefined && changes.origin !== current?.origin)
          await services.projectContributions.clearPushAddress(repoId);
        // A batch keeps one commit for each change, so a project that allows
        // only squash merges is refused batched pull requests with its reason.
        const batched = changes.delivery === "queue-pr" && current?.delivery !== "queue-pr";
        if (batched && changes.origin === undefined)
          await services.batches.refuseSquashOnly(repoId);
        return await saveWithBatchName(services, repoId, changes, (rest) =>
          saveFollowingFolder(services, repoId, rest, () =>
            configureWithAccount(services, before, repoId, rest),
          ),
        );
      } catch (caught) {
        const text = caught instanceof Error ? caught.message : String(caught);
        services.broadcastEvent({
          type: "firstmate_note",
          text: `Could not change the project's settings - ${text}`,
        });
        throw caught;
      }
    },

    "miko:repos:batch-name-files": (repoId, name) => batchNameFiles(services, repoId, name),

    "miko:repos:apply-file-settings": async (repoId, commit) => {
      await services.projectFiles.applySettings(repoId, commit);
      const repo = services.repos.get(repoId);
      if (!repo) throw new Error(`Unknown repo_id "${repoId}".`);
      return repo;
    },

    "miko:repos:offer-folder": (path) => services.projectSetups.offerFolder(path),

    // Where new projects go: refused folders throw their reason, which
    // Settings shows beside the control.
    "miko:repos:folder": () => services.repos.projectsFolder(),

    "miko:repos:folder:set": (path) => services.repos.setProjectsFolder(path),

    "miko:computers:resources": (...demand) => services.computerResourceFeed.readAs(demand[0]),
    "miko:computers:presence": () => computerPresenceOf(services.computers.list()),
    "miko:computers:directions": () => services.computerDirections(),

    // Devices and pairing (docs/devices.md): the link goes back to this
    // Mac's own window only; the catalog keeps making one the captain's.
    "miko:devices:list": () => services.computers.list(),
    "miko:devices:invite": (request) => services.inviteDevice(request),
    "miko:devices:remove": (deviceId, when) => services.computers.remove(deviceId, when),
    ...deviceSwitchHandlers(services),
    "miko:devices:rename": (...a) => services.devices.rename(...a, services.ownComputerName),
    // Answered in `Computers.foldAsked`, which knows the window that asked.
    "miko:devices:fold": () =>
      Promise.reject(new Error("Only a Mac's own window folds its entry.")),
    "miko:devices:keep": (deviceId) => services.computers.keep(deviceId),
    "miko:devices:update-later": (deviceId) => services.computers.updateLater(deviceId),
    "miko:devices:restart": (deviceId) => services.computers.restart(deviceId),
    "miko:devices:carry-on": (from, to) => services.computers.carryOn(from, to),
    "miko:devices:push": phoneOnly("miko:devices:push"),
    "miko:devices:phone-tailscale": phoneOnly("miko:devices:phone-tailscale"),
    // This Mac's own SSH connection to a computer it added by its address
    // (docs/devices.md, "Through the home's SSH"): the captain's Try again,
    // and his Change address.
    "miko:devices:try-again": (deviceId) => ({
      tried: services.sshConnections.tryAgain(deviceId),
    }),
    // A Mac's row's Fix it (docs/devices.md, "A Mac that has not finished
    // setting up"): its window, connected now, checks its work half again.
    "miko:devices:fix-work": (deviceId) => ({ asked: services.computers.fixWork(deviceId) }),
    // The row's Update of an app behind (docs/devices.md, "Updating the app open there").
    "miko:devices:update-app": (deviceId) => ({ asked: services.computers.updateApp(deviceId) }),
    // Answered by `Computers.appFollowAsked`, which knows the app whose connection told it.
    "miko:devices:app-follow": () => {
      throw new Error(APP_FOLLOW_ONLY);
    },
    // Answered by `Computers.workSetupAsked`, which knows the Mac whose window told it.
    "miko:devices:work-setup": () => {
      throw new Error(WORK_SETUP_ONLY);
    },
    "miko:devices:change-address": (deviceId, address) =>
      refusalAsAnswer(() => services.remoteLogin.changeAddress(deviceId, address)),
    // Every build offers them on the Mac where Firstmate lives, + A phone
    // included (docs/devices.md, "Settings -> Devices").
    "miko:devices:shown": () => ({ shown: true }),
    ...pairedBrowserHandlers(services),
    "miko:devices:stop": (linkId) => {
      services.devices.stop(linkId);
      return { ok: true as const };
    },
    // Adding a Mac by its address, and updating Firstmate there, over the
    // captain's own SSH (docs/devices.md, "Adding a computer by its address").
    // Another Firstmate's Mac is asked about once; `leave` is the captain's yes.
    // An add the first mate's card began tells the first mate how it ended.
    "miko:devices:add": (address, options) =>
      services.cardAdds.watch(address, () => services.remoteLogin.addOrAsk(address, options)),
    // Join by its address from the window beside a command (docs/run.md,
    // "Joining another computer"): this first mate keeps the SSH trust, so
    // it asks there, and only the window's program hears the link.
    "miko:devices:link-at": (address, options) => services.remoteLogin.linkAt(address, options),
    // Setting the first mate up on another computer from the welcome screen
    // (docs/first-launch.md, "Setting it up from here"), on the person's click.
    "miko:devices:home-at": (address, options) => services.remoteLogin.homeAt(address, options),
    "miko:devices:home-at-cancel": (address) => {
      services.remoteLogin.cancelHomeAt(address);
      return { ok: true as const };
    },
    "miko:devices:update": (deviceId, options) =>
      refusalAsAnswer(
        () => {
          // The captain's Match is their yes to that computer running this
          // Mac's source, asked once per computer (docs/devices.md, "Matching the home's build").
          services.computers.allowSource(deviceId);
          return services.computers.update(deviceId, options);
        },
        options?.address !== undefined || options?.packageFallback === true,
      ),
    ...deviceReachHandlers(services),
    "miko:devices:tailscale:get": () => services.tailscale.status(),
    "miko:devices:tailscale:devices": () => deviceTailscale.list(),
    "miko:devices:tailscale:set": ({ enabled, deviceId }) => {
      refuseUnless(policyNow(), ["phones", "work-computers"]);
      return deviceTailscale.setEnabled(deviceId, enabled);
    },
    "miko:devices:tailscale:logout": (input) => deviceTailscale.logout(input?.deviceId),
    // Where a project's next task starts (docs/helper.md, "Runs on"): only a
    // computer that runs work on the list, or null for this Mac.
    "miko:devices:runs-on": (repoId, deviceId) => {
      try {
        const resolved =
          deviceId === null ? null : resolveTakingWork(deviceId, services.devices.list());
        return services.repos.setRunsOn(repoId, resolved === "this-mac" ? null : resolved);
      } catch (caught) {
        // A refused change is a feed line, as a refused project setting is.
        const text = caught instanceof Error ? caught.message : String(caught);
        services.broadcastEvent({
          type: "firstmate_note",
          text: `Could not change where the project runs - ${text}`,
        });
        throw caught;
      }
    },
    // A computer that runs work signing in to its own subscriptions
    // (docs/helper.md, "Its own sign-ins"). The 18 action channels below are
    // aliases of the unified `miko:accounts:*`, `miko:forges:*` and `miko:auth:*`
    // handlers until the next major removes them (`computer-sign-in-channels`).
    "miko:devices:sign-ins": () => services.deviceSignIns.read(),
    "miko:devices:sign-in": (deviceId, providerId, type, accountId) =>
      accountId
        ? services.deviceSignIns.start(deviceId, providerId, type, accountId)
        : (signInActions["miko:accounts:add"](providerId, type, { deviceId }) as Promise<{
            signInId: string;
          }>),
    "miko:devices:sign-in:answer": (signInId, promptId, value) =>
      replyAuthPrompt(promptId, value, signInId),
    "miko:devices:sign-in:cancel": (signInId) => cancelAuth(signInId),
    "miko:devices:sign-out": (deviceId, accountId) =>
      accounts["miko:accounts:remove"](accountId, deviceId),
    "miko:devices:forge-sign-in": (deviceId, host) =>
      signInActions["miko:forges:sign-in"](host, deviceId) as Promise<{ signInId: string }>,
    "miko:devices:forge-sign-in-cli": (deviceId, host) =>
      signInActions["miko:forges:sign-in-cli"](host, deviceId),
    "miko:devices:forge-sign-in-key": (deviceId, input) =>
      signInActions["miko:forges:sign-in-key"](input, deviceId),
    "miko:devices:forge-sign-in-browser": (deviceId, input) =>
      signInActions["miko:forges:sign-in-browser"](input, deviceId) as Promise<{
        signInId: string;
      }>,
    "miko:devices:forge-sign-out": async (deviceId, host) => {
      await signInActions["miko:forges:sign-out"](host, deviceId);
      return { ok: true as const };
    },
    "miko:devices:custom:address": (deviceId, baseUrl) =>
      signInActions["miko:accounts:custom:address"](baseUrl, deviceId),
    "miko:devices:custom:profiles": (deviceId) =>
      signInActions["miko:accounts:custom:profiles"](deviceId),
    "miko:devices:custom:review": (deviceId, baseUrl, mode, pem) =>
      signInActions["miko:accounts:custom:review"](baseUrl, mode, pem, deviceId),
    "miko:devices:custom:connect": (deviceId, input) =>
      signInActions["miko:accounts:custom:connect"](input, deviceId),
    "miko:devices:custom:check": (deviceId, draftId, modelId) =>
      signInActions["miko:accounts:custom:check"](draftId, modelId, deviceId),
    "miko:devices:custom:discover": (deviceId, draftId) =>
      signInActions["miko:accounts:custom:discover"](draftId, deviceId),
    "miko:devices:custom:cancel": (deviceId, draftId) =>
      signInActions["miko:accounts:custom:cancel"](draftId, deviceId),
    "miko:devices:custom:save": (deviceId, draftId, paused) =>
      signInActions["miko:accounts:custom:save"](draftId, paused, deviceId),
    "miko:devices:custom:recheck": (deviceId, accountId) =>
      signInActions["miko:accounts:custom:recheck"](accountId, deviceId),

    "miko:cards:list": () => services.supervisor.cards.ended.stack().map(drawn),
    "miko:cards:sync": async (version) => {
      const cards = services.supervisor.cards.ended.stack().map(drawn);
      const current = await cardStackVersion(cards);
      return { stale: current !== version, version: current };
    },
    "miko:cards:places": () => {
      const { places, rows } = services.supervisor.cards.places();
      return { places, rows: rows.map(drawn) };
    },

    // INF-2553: a captain's choice or close goes out to every view before its
    // result does, so a view settling its prediction on the next snapshot
    // never waits out the stack's coalescing window.
    "miko:cards:act": (cardId, actionId, source, value, submission) => {
      try {
        const result = services.supervisor.cardActions.act(
          cardId,
          actionId,
          source,
          value,
          submission,
        );
        services.supervisor.cards.flushBroadcast();
        // The first mate's add card: the add its button opens is watched.
        services.cardAdds.chose(result);
        return result;
      } catch (error) {
        if (!(error instanceof CardChoiceUnavailableError)) throw error;
        return { refusal: error.message };
      }
    },

    "miko:cards:minimize": (cardId, minimized) => {
      services.supervisor.cards.setMinimized(cardId, minimized);
      return { ok: true as const };
    },
    "miko:cards:show": (cardId) => {
      const { cards } = services.supervisor;
      const aside = cards.ended.get(cardId)?.minimized === true;
      if (cards.has(cardId) || aside) cards.showOpenCard(cardId);
      const open = cards.shown(cardId);
      if (open) return withPlaceQuestion(open, services.tasks);
      const past = cards.past(cardId);
      if (!past) throw new Error(`No card ${cardId}. Read its id from the task record.`);
      if (!aside) services.broadcastEvent({ type: "past_card_shown", cardId });
      return withPlaceQuestion(past, services.tasks);
    },
    // Pointing, as show-card does (primitives/app-actions.md): the window
    // opens the record or the Settings page, and nothing is stored.
    "miko:tasks:show": (ref) => {
      const task = services.tasks.get(ref) ?? services.tasks.byKey(ref);
      if (!task) throw new Error(`No task ${ref}. Read its key from the task board or tasks.`);
      services.broadcastEvent({ type: "task_record_shown", taskId: task.id });
      return { id: task.id, key: task.key ?? "", title: task.title };
    },
    "miko:settings:show": (show) => {
      services.broadcastEvent({
        type: "settings_shown",
        section: show.section,
        ...(show.item ? { item: show.item } : {}),
      });
      return { ok: true as const };
    },
    "miko:cards:close": (cardId) => {
      services.supervisor.close(cardId);
      services.supervisor.cards.flushBroadcast();
      return { ok: true as const };
    },
    "miko:cards:note-done": (cardId, submission, value) => {
      services.supervisor.pressNote(cardId, submission, value);
      services.supervisor.cards.flushBroadcast();
      return { ok: true as const };
    },

    "miko:cards:thread": (cardId) => services.supervisor.cards.thread(cardId),
    "miko:cards:drafts": () => services.cardDrafts.read(),
    "miko:cards:review-models": (cardId, actionId) =>
      services.supervisor.cardActions.reviewModels.read(cardId, actionId),
    "miko:cards:build-menu": (cardId, actionId, computer) =>
      services.supervisor.cardActions.buildMenus.read(
        cardId,
        actionId,
        computer,
        services.devices.names.own() ?? services.ownComputerName,
      ),
    "miko:cards:draft": (cardId, change) => services.cardDrafts.change(cardId, change),

    ...cardMediaHandlers(services),

    // The captain's click on a card's page from its task's project
    // (docs/task-browser.md, "A page from the project"): only the path the
    // host wrote on the card, checked again inside the project folder as it
    // is now, and opened in the task's own browser with the captain in
    // control. The card is left as it was; the answer names the browser
    // for the view to open on.
    "miko:cards:open-page": async (cardId) => {
      const card = services.supervisor.cards.snapshot().find((shown) => shown.id === cardId);
      const page = card?.attachment;
      if (page?.kind !== "page" || page.taskId !== card?.taskId) {
        return { refusal: "This card has no page to open." };
      }
      const record = services.tasks.get(page.taskId);
      const repo = record?.repoId ? services.repos.get(record.repoId) : undefined;
      if (!repo) return { refusal: "This page's project is no longer in Settings → Projects." };
      const found = projectPageFile(repo.path, page.path);
      if ("refusal" in found) return { refusal: found.refusal };
      if (services.browserDisabled?.(page.taskId)) return { refusal: browserPolicyResult().text };
      if (!services.browsers) return { refusal: NO_TASK_BROWSERS };
      const opened = await services.browsers.openPage(page.taskId, {
        folder: repo.path,
        path: page.path,
      });
      return opened.ok ? { browser: opened.handle } : { refusal: opened.text };
    },

    "miko:cards:file": (cardId, fileId, offset) => services.cardFiles.piece(cardId, fileId, offset),
    "miko:cards:past": (cardId) => {
      const past = services.supervisor.cards.past(cardId);
      return past ? withPlaceQuestion(past, services.tasks) : null;
    },
    "miko:cards:show-past": (cardId) => {
      const past = services.supervisor.cards.past(cardId);
      if (!past)
        throw new Error(
          `No closed card ${cardId}. Read the card id from the task's closing resolution (tasks by key); a card still on the stage is already shown.`,
        );
      services.broadcastEvent({ type: "past_card_shown", cardId });
      return withPlaceQuestion(past, services.tasks);
    },

    // What's new (docs/release-notes.md "Reading a note again"): the notes the
    // app showed, and the one door that brings one forward as it was shown.
    "miko:release-notes:list": () =>
      releaseNotesView(services.settings.getReleaseTracking(), host.app.version),
    "miko:release-notes:show": (version) => {
      const { notes } = releaseNotesView(services.settings.getReleaseTracking(), host.app.version);
      const note = releaseNoteToShow(notes, version);
      if (!note)
        throw new Error(
          version
            ? `No release note for ${version} was shown here. Read the versions from ${seatTool("app_state")}.`
            : "No release notes yet.",
        );
      const open = services.supervisor.cards.has(note.cardId);
      if (!open && !services.supervisor.cards.past(note.cardId))
        throw new Error(`The release note for ${note.version} can no longer be read.`);
      services.broadcastEvent({
        type: open ? "open_card_shown" : "past_card_shown",
        cardId: note.cardId,
      });
      return { ...note, open };
    },

    ...starHandlers(services),

    "miko:settings:listings:get": (fresh) => services.listings.view(fresh),
    "miko:settings:listings:find": (ask) => services.listings.find(ask),
    "miko:settings:listings:look": (id) => services.listings.look(id),
    "miko:settings:listings:picture": (ask) => services.listings.picture(ask),
    "miko:settings:listings:add": (id) => services.listings.add(id),

    "miko:cards:seen": (cardId, offerId) => {
      services.supervisor.cards.seen(cardId, offerId);
      return { ok: true as const };
    },

    "miko:cards:seen-update": (cardId, lifecycleId, updateId) => {
      services.supervisor.cards.seenUpdate(cardId, lifecycleId, updateId);
      return { ok: true as const };
    },

    // A reply never moves its card (docs/card-threads.md); an older view's
    // fourth argument, whether the card was leaving, is read no more.
    "miko:cards:reply": (cardId, payload, submission) =>
      services.supervisor.cardActions.replyFromView(
        cardId,
        payload,
        submission,
        projectFilterOf(payload, services.captainPlaces.fromPhone()),
      ),

    "miko:app:first-run": () => services.firstRun.view(),
    "miko:app:first-run:crew-word": (word) => services.firstRun.noteCrewWord(word),

    ...dictationHandlers(services.dictation, host.voice, host.app, emit),
    "miko:home-login:get": async () => ({
      startAtLogin: await startAtLogin(),
      platform: host.app.platform,
    }),
    "miko:home-login:set": async (enabled) => {
      const actual = await startAtLogin(enabled);
      recordStartAtLogin(services.paths.userData, actual);
      return { startAtLogin: actual, platform: host.app.platform };
    },
    "miko:presence:get": async () => ({
      startAtLogin: await startAtLogin(),
      showInDock: services.settings.getShowInDock(),
    }),
    "miko:presence:set": async (settings) => {
      const startsAtLogin = await startAtLogin(settings.startAtLogin);
      recordStartAtLogin(services.paths.userData, startsAtLogin);
      services.settings.setShowInDock(settings.showInDock);
      host.presence.setShowInDock(settings.showInDock);
      // The first mate keeps Show in Dock; a window in another program applies it to itself.
      emit("miko:presence:dock", { showInDock: settings.showInDock });
      return { startAtLogin: startsAtLogin, showInDock: services.settings.getShowInDock() };
    },

    // Answered below, where the window that answers is known.
    "miko:view:answer": () => {
      throw new Error("A window's answer is heard only from that window.");
    },
    "miko:view:tailscale": () => ({ ok: true as const }),
    "miko:own-window:answer": (id, answer) => {
      ownWindow?.answer(id, answer);
      return { ok: true as const };
    },
    "miko:own-window:focused": () => {
      services.quota.onWindowFocus();
      services.personal.windowFocused();
      return { ok: true as const };
    },
    "miko:settings:keys:get": () => services.preferences.keymap(),
    "miko:settings:keys:set": (keymap) => {
      services.preferences.setKeymap(keymap);
      return { ok: true as const };
    },
    "miko:runbooks:files": (request) =>
      services.runbooks.files(request.kind === "builtin" ? request.id : undefined),
    "miko:runbooks:read": (request, file, offset) =>
      services.runbooks.readFile(request.kind === "builtin" ? request.id : undefined, file, offset),
    // Only the local window gets a path, with a private copy for built-ins.
    "miko:runbooks:folder": (request) =>
      request.kind === "personal"
        ? services.runbooks.personalFolder()
        : services.runbooks.view(request.id, host.temporaryDir?.() ?? tmpdir()),
    // Each names the window that asks, which only its own connection does (`answerViewer`).
    "miko:own-window:here": refuse(OWN_WINDOW_ONLY),
    "miko:own-window:unsent-words": refuse(OWN_WINDOW_ONLY),
    "miko:update:hold": refuse(OWN_WINDOW_ONLY),
    "miko:own-window:secret-copy": refuse(OWN_WINDOW_ONLY),
    "miko:window:front": refuse(WINDOW_ONLY),
    "miko:window:someone-here": refuse(WINDOW_ONLY),
    "miko:call:start": refuse(CALL_WINDOW_ONLY),
    "miko:call:audio": refuse(CALL_WINDOW_ONLY),
    "miko:call:card": refuse(CALL_WINDOW_ONLY),
    "miko:call:moved": refuse(CALL_WINDOW_ONLY),
    "miko:call:output": refuse(CALL_WINDOW_ONLY),
    // The first mate's own end; a window's comes with its viewer (`answerViewer`).
    "miko:call:end": (callId) => {
      services.calls.end(callId);
      return { ok: true };
    },
    ...localYesHandlers(services),

    "miko:update:check": () => services.updateChecker.checkNow(),
    "miko:update:channel": (channel) => {
      if (!services.updateChecker.setChannel)
        throw new Error("This installation does not support changing its update channel here.");
      return services.updateChecker.setChannel(channel);
    },

    "miko:update:open-release": async () => {
      await services.updateChecker.openReleasePage();
      return { ok: true as const };
    },

    // Only a local install can carry allowPasswordFree. A paired window uses a separate SSH step.
    "miko:admin-step:home": (request) => services.adminSteps.ask(request),
    "miko:update:install": (options) => services.updateChecker.install(options),
    ...dispatcherHomeUpdates(options),
    "miko:update:later": () =>
      services.updateChecker.later?.() ?? services.updateChecker.getStatus(),

    "miko:retention:purge": async () => {
      // D-13 + Q4: the purge clears every task, the Firstmate agent's rolling
      // session (its Pi files, its Claude copies and sidecars, and a retired
      // supervision transcripts dir if one remains), the persisted activity
      // feed, and the personal extensions' store and compiled cache alike
      // (the workspace's files stay, like a repo's). Where knowledge is on
      // it clears that collection too, after every crewmate that could write
      // to it has stopped; a stable build has none and leaves its folder
      // alone (docs/knowledge.md). Pending reply checks and their cases go
      // too, with the captain's words they hold (docs/decision-models.md).
      // The Claude client's own copies stay. A folder or file of any part
      // that refused removal fails the purge only after every other part has
      // gone.
      const { purged: purgedTasks, refusal } = await services.supervisor.purgeAllTasks();
      const refusals: unknown[] = refusal === undefined ? [] : [refusal];
      services.corrections?.cases.purge();
      refusals.push(...(await services.firstmate.reset()));
      // Right after the reset, which drops every message sent until then: one
      // sent from here on is kept, and so is the file its long text went to.
      refusals.push(...(await removeOverflowFiles()));
      services.activity.clear();
      refusals.push(...((await services.knowledge?.purge()) ?? []));
      refusals.push(...(await services.personal.purge()));
      // The links of the cards the purge removed end; the fingerprint stays (docs/card-links.md).
      // Before the waits below, which can be long: a quit during one would leave them open.
      await services.cardLinks
        .endWhereCardGone()
        .catch((refused: unknown) => refusals.push(refused));
      // The captain's purge answer on INF-8658: kept working files go with the tasks.
      await services.keptFiles.removeAll().catch((refused: unknown) => refusals.push(refused));
      // The tasks' working copies went to the trash, where an earlier
      // delete's leftovers may stand too.
      refusals.push(...(await services.workspace.emptyTrash()));
      if (refusals.length > 0) throw refusals[0];
      return { purgedTasks };
    },

    // Settings' rows Set by your organization (docs/managed-policy.md).
    "miko:policy:get": () => services.policy.current(),

    // Settings' rows on a Claude Code policy (docs/harness-policies.md).
    "miko:claude-policy:get": () => services.claudePolicy(),

    "miko:retention:scope": () => ({
      knowledge: services.knowledge !== undefined,
      kept: services.integrations.keptShown(),
    }),

    // INF-952: only the words from outside go, from every saved conversation
    // on this computer, and every other word stays (docs/task-retention.md,
    // "Words from outside").
    "miko:retention:delete-outside": (label) => services.savedOutsideData.deleteNow(label),

    // Keep a closed task's working files (docs/task-retention.md, "Keeping
    // working files longer"): the row's view, its length and Remove.
    "miko:retention:kept-files:get": () => services.keptFiles.view(),
    "miko:retention:kept-files:set": (length) => services.keptFiles.setLength(length),
    "miko:retention:kept-files:remove": () => services.keptFiles.removeAll(),
    "miko:retention:kept-files:computers": () => services.keptFiles.computers(),

    ...setAsideHandlers(services),

    ...knowledgeHandlers(services),

    // The feed is a view (task-system P3): the record's own feed-worthy
    // timeline events merged with the few task-less activity lines.
    "miko:feed:recent": (read) =>
      namedFor(read, recentFeed(services.tasks, services.activity, 200)),

    "miko:crew:counts": () => services.supervisor.facts.crewCounts(),

    "miko:tasks:board": (read) => services.taskProtocol.boardRead(read),

    "miko:tasks:detail": async (taskId, read) =>
      namedFor(read, await services.taskProtocol.detailRead(taskId)),

    // The task card's Crewmate tab (docs/task-card-tabs.md, "The Crewmate tab").
    // The window on this computer applies a tail itself; a paired view or phone only once its hello lists it.
    "miko:tasks:crewmate": (taskId, held) =>
      services.taskProtocol.crewmateRead(
        taskId,
        held,
        !askedFromAView() || askingViewLists(CREWMATE_TRANSCRIPT_TAILS),
      ),

    "miko:tasks:crewmate:live": (taskId) =>
      services.crewLive.read(taskId, services.supervisor.facts.turnStartedAt(taskId)),

    "miko:tasks:crewmate:result": (taskId, ref) =>
      services.taskProtocol.crewmateResult(taskId, ref),

    "miko:tasks:crewmate:picture": (taskId, ref) =>
      services.taskProtocol.crewmatePicture(taskId, ref),

    "miko:tasks:secret": (taskId, ask) =>
      services.taskProtocol.secret(taskId, ask, services.crewLive.writing(taskId)),

    "miko:tasks:search": (query, read) => services.taskProtocol.search(query, read),
    "miko:tasks:keys": (keys) => services.taskProtocol.byKeys(keys),
    "miko:tasks:asks": () => services.askBoard.read(),

    "miko:tasks:opened": (taskId) => ({ opened: services.tasks.markOpened(taskId) }),

    ...browserHandlers(services),

    ...projectHandlers(services),

    "miko:quota:snapshot": () => services.quota.latest() ?? null,

    // Settings' Refresh and command search's Recheck allowance are the
    // first mate's recheck: a switched login is read first, and a seat paused
    // on a spent allowance reads its way back.
    // Each computer that runs work in reach reads its own allowance at the
    // same time; its reading arrives as its sign-ins.
    "miko:quota:refresh": async () => {
      const [snapshot] = await Promise.all([
        services.firstmate.recheckAllowance(),
        services.deviceSignIns.readAllowance(),
      ]);
      return snapshot ?? null;
    },

    // Opening Subscriptions reads the allowances only a press reads.
    "miko:quota:opened": async () => {
      void services.deviceSignIns.readAllowance("opened");
      return (await services.allowanceOpened?.()) ?? services.quota.latest() ?? null;
    },

    // A computer that runs work checks its own account (`model-check-on-computers`).
    "miko:models:check": async (accountId, deviceId) =>
      deviceId
        ? services.computerPort.at(deviceId).signIns.checkModels(accountId)
        : ((await services.checkModels?.(accountId)) ?? { outcome: "none" }),

    "miko:quota:models": () => services.quota.latestModels() ?? null,

    "miko:settings:routing:get": () => services.settings.getRoutingSettings(),

    "miko:settings:routing:set": (settings) => {
      services.settings.setRoutingSettings(settings);
      return services.settings.getRoutingSettings();
    },

    ...appearanceHandlers(services),
    ...crewGroupingHandlers(services, (look) => outer("miko:settings:appearance:set", [look])),

    // What a panel reads of each named setting (`settings.current`): the
    // line's own current answer, cut to its panel value (src/shared/panelSettings.ts).
    "miko:settings:current": (names) =>
      panelSettingsNow(names, async (name) => {
        // The saved limit alone: the line's own answer also walks recent usage.
        if (name === "cost-limit") return { limit: services.settings.getTaskCostLimit() };
        const current = ACTIONS[name].current;
        if (!current) throw new Error(`${name} holds no setting to read.`);
        return (handlers as unknown as Record<string, () => unknown>)[current]?.();
      }),

    "miko:settings:layout:get": () => services.settings.getLayout(),

    "miko:settings:layout:set": (layout) => services.preferences.setLayout(layout),

    // The host-owned switch (Step 5): the window's control is the only
    // caller, so the reason is always the captain's own.
    "miko:settings:panels:set": (enabled) =>
      services.preferences.setPersonalPanels(enabled, "captain"),

    "miko:shell:preferences": () => services.preferences.get(),

    // The two switches (roadmap 1.4): every write goes through the one
    // writer, which pushes the whole view back as `miko:sharing`.
    "miko:settings:sharing:get": () => services.sharing.get(),

    "miko:settings:sharing:set": (channel, enabled) => services.sharing.setSwitch(channel, enabled),

    "miko:settings:sharing:viewed": (channel) => services.sharing.markViewed(channel),

    "miko:settings:sharing:preview": () => services.sharing.preview(),

    "miko:settings:sharing:ask": (answer) => services.sharing.answerAsk(answer),

    "miko:settings:sharing:phone": phoneOnly("miko:settings:sharing:phone"),
    "miko:settings:sharing:report-preview": phoneOnly("miko:settings:sharing:report-preview"),
    "miko:settings:sharing:report": phoneOnly("miko:settings:sharing:report"),

    // Cards shared as links (docs/card-links.md): only create and update send any part of a card.
    "miko:card-links:get": () => services.cardLinks.view(),

    "miko:card-links:card": (cardId) => services.cardLinks.cardState(cardId),

    "miko:card-links:preview": (cardId, choices, look) =>
      services.cardLinks.preview(cardId, choices, look),

    "miko:card-links:post": (cardId, choices, look) =>
      services.cardLinks.post(cardId, choices, look),

    "miko:card-links:post-switch": (on) => services.cardLinks.postSwitch(on),

    "miko:card-links:create": (cardId, choices, look) =>
      services.cardLinks.create(cardId, choices, look),

    "miko:card-links:update": (linkId, choices, look) =>
      services.cardLinks.update(linkId, choices, look),

    "miko:card-links:end": (linkId) => services.cardLinks.end(linkId),

    "miko:card-links:show-decision": (linkId, on) => services.cardLinks.showDecision(linkId, on),

    // Votes and notes from a card's links, for the author's windows alone (docs/card-links.md).
    "miko:card-link-input:counts": () => services.cardLinkInput.counts(),

    "miko:card-link-input:card": (cardId) => services.cardLinkInput.input(cardId),

    "miko:card-link-input:remove": (cardId, noteId) =>
      services.cardLinkInput.remove(cardId, noteId),

    ...plainSettingsChannels(services),
    "miko:settings:notifications:get": () => services.settings.getNotificationsEnabled(),

    "miko:settings:notifications:set": (enabled) => {
      services.settings.setNotificationsEnabled(enabled);
      services.notificationsSwitched?.();
      return services.settings.getNotificationsEnabled();
    },

    "miko:settings:firstmate-model:get": () => services.settings.getFirstmateModel(),

    "miko:settings:firstmate-model:set": async (model) => {
      // The same gate the account setter reads: a model the Firstmate
      // cannot run on - a provider without the role, or one whose every
      // account is out of the seat's reach - is refused with the reason,
      // never pinned for the next attach to fail on.
      if (
        model !== null &&
        !(isCustomApiProvider(model.provider)
          ? services.vault
              .list(model.provider)
              .some(
                (account) => account.enabled && services.vault.customChecked(account.id, model.id),
              )
          : services.flagship.servesFirstmate(model.provider))
      ) {
        const account = services.vault.list(model.provider)[0];
        const name = services.flagship.providerNameOf(model.provider);
        throw new Error(
          account
            ? (services.flagship.ineligibilityReason(account.id) ??
                `${name} cannot run your first mate.`)
            : providerServesRole(model.provider, "firstmate")
              ? `${name} is not connected.`
              : `${name} cannot run your first mate.`,
        );
      }
      // Choosing a checked custom model is the explicit seat placement. Its
      // generated provider belongs to exactly one account, never a fallback.
      if (model && isCustomApiProvider(model.provider)) {
        const account = services.vault.list(model.provider)[0];
        if (account) services.settings.setFirstmateAccount(account.id);
      }
      await services.firstmate.applyModelSetting(model);
      services.firstRun.reconcile();
      emit("miko:models:changed", { ok: true });
      return services.settings.getFirstmateModel();
    },

    "miko:settings:local-orchestrator:get": () => services.localOrchestrator.view(),

    "miko:settings:local-orchestrator:set": async (setting) => {
      const view = await services.localOrchestrator.set(setting);
      // The seat is a model that can answer, so the first-run gate follows it.
      services.firstRun.reconcile();
      return view;
    },

    // What a picker may offer: the listed pool (docs/model-lists.md) plus the
    // user's own models.json providers. Everything else served stays
    // reachable by name through the slot view's `byName`.
    "miko:models:available": () => services.slots.listedOf(services.availableModels()),

    "miko:models:slots": () => services.slots.view(),

    "miko:models:slots:set": (key, slot, on) => {
      const separator = key.indexOf("/");
      const provider = key.slice(0, separator);
      const modelId = key.slice(separator + 1);
      const checkedThere = services.deviceSignIns
        .view()
        .some((device) =>
          (device.signIns?.custom ?? []).some(
            (view) =>
              view.enabled &&
              device.signIns?.accounts.some(
                (account) => account.id === view.accountId && account.providerId === provider,
              ) &&
              view.models.some((model) => model.id === modelId && model.checked),
          ),
        );
      if (
        on &&
        isCustomApiProvider(provider) &&
        !checkedThere &&
        !services.vault
          .list(provider)
          .some((account) => account.enabled && services.vault.customChecked(account.id, modelId))
      )
        throw new Error("Check and enable this custom model before assigning it to crew.");
      services.slots.setSlotMembership(key, slot, on);
      emit("miko:models:changed", { ok: true });
      return services.slots.view();
    },

    "miko:models:speed:set": (key, speed) => {
      services.slots.setSpeed(key, speed);
      emit("miko:models:changed", { ok: true });
      return services.slots.view();
    },

    "miko:models:reasoning:set": (key, slot, level) => {
      services.slots.setReasoning(key, slot, level);
      emit("miko:models:changed", { ok: true });
      return services.slots.view();
    },
    "miko:models:reasoning:persistent:set": (key, slot) => {
      services.slots.setReasoning(key, slot, "persistent");
      emit("miko:models:changed", { ok: true });
      return services.slots.view();
    },

    "miko:models:slots:reset": (...args) => {
      services.slots.reset(args[0]);
      emit("miko:models:changed", { ok: true });
      return services.slots.view();
    },

    // Decision models (S7b). The row and the key are separate calls on
    // purpose: nothing here ever returns a key.
    "miko:settings:decisions": () => services.decisions.view(),

    "miko:settings:decisions:set": (decisions) => services.decisions.setSettings(decisions),

    "miko:decisions:key:set": (id, key) => services.decisions.setKey(id, key),

    "miko:decisions:key:remove": (id) => services.decisions.removeKey(id),

    // Live voice models (docs/live-voice.md): as with Decisions, the key has
    // its own write-only call and nothing here returns it.
    "miko:settings:live-voice": async () => {
      await services.liveVoice.refresh();
      return services.liveVoice.view();
    },
    "miko:settings:live-voice:set": (sent) => services.liveVoice.set(sent),
    "miko:settings:live-voice:style": (sent) => services.liveVoice.setStyle(sent),
    "miko:live-voice:sample": (pick) => services.voiceSamples.hear(pick),
    "miko:live-voice:key:set": (key) => services.liveVoice.setKey(key),
    "miko:live-voice:key:remove": () => services.liveVoice.removeKey(),
    "miko:live-voice:openai-key:set": (key) => services.liveVoice.setOpenAiKey(key),
    "miko:live-voice:openai-key:remove": () => services.liveVoice.removeOpenAiKey(),
    "miko:call:shown": () => ({ shown: true }),
    "miko:call:now": () => services.calls.now,

    "miko:decisions:use:set": (request) => {
      const view = services.decisions.setUse(request);
      services.eventScreenOffer?.turnedOn();
      return view;
    },

    "miko:auth:providers": () => services.providerViews(),

    "miko:accounts:custom:prepare": (input) => services.vault.customPrepare(input),
    "miko:accounts:custom:list": () => services.vault.customViews(),
    "miko:accounts:custom:file": () => customApiFile().view(),
    "miko:accounts:custom:file:set": (path) => customApiFile().set(path),

    "miko:accounts:list": () => services.vault.views(),

    ...signInActions,
    ...accounts,
    ...resetHandlers(services, host),

    // The sign-ins where projects live (git integration PR 1.2): the
    // service pushes the whole view as `miko:forges` after every change.
    "miko:forges:projects": (host) => services.homeForges.projects(host),
    "miko:forges:projects-listed": (host) => services.homeForges.projectsListed(host),

    "miko:forges:list": () => services.forges.view(),

    "miko:forges:changes": () => services.forgeChanges(),

    ...secretsHandlers(services, viewWindows),
    ...homeMoveHandlers(options.homeMove, () => refusalUnless(policyNow(), ["work-computers"])),
    ...standbyHandlers(options.standbys, () => refusalUnless(policyNow(), ["work-computers"])),
    ...integrationHandlers(services, options.signInReturns, say),
    "miko:settings:firstmate-account:get": () => services.settings.getFirstmateAccount(),

    "miko:settings:firstmate-account:set": async (accountId) => {
      // Eligibility is enforced here too, not only at derivation: an
      // explicit pin is the one path a caller could otherwise use to bind
      // the orchestrator to an account its seat cannot stand on.
      if (accountId !== null && !services.flagship.isEligible(accountId)) {
        throw new Error(
          services.flagship.ineligibilityReason(accountId) ??
            "That account cannot run your first mate.",
        );
      }
      // The seat stands on an account of its model's provider; any other
      // would be replaced at the next bind, so it is refused in words that
      // point at the model instead.
      const model = services.settings.getFirstmateModel();
      const provider = accountId === null ? undefined : services.flagship.providerOf(accountId);
      if (
        accountId !== null &&
        model &&
        providerServesRole(model.provider, "firstmate") &&
        provider !== model.provider
      ) {
        const name = services.flagship.providerNameOf(provider ?? "");
        throw new Error(
          `${services.flagship.labelOf(accountId) ?? "That account"} is a ${name} account, and your first mate answers with ${services.flagship.providerNameOf(model.provider)}. Choose a ${name} model for your first mate first.`,
        );
      }
      const from = services.settings.getFirstmateAccount();
      services.settings.setFirstmateAccount(accountId);
      // An explicit pin is a policy rebind: applied now if idle, else at the
      // next idle boundary.
      await services.firstmate.applyAccountSetting(from);
      // An open Intelligence tab shows the pick, whoever made it.
      emit("miko:models:changed", { ok: true });
      return services.settings.getFirstmateAccount();
    },

    "miko:auth:prompt-reply": (promptId, value, signInId) =>
      replyAuthPrompt(promptId, value, signInId),

    "miko:auth:cancel": (signInId) => cancelAuth(signInId),

    "miko:observe:enabled": () => ({ enabled: services.observe.enabled }),

    "miko:observe:sessions": () => services.observe.list(),

    "miko:observe:detail": (sessionId) => services.observe.detail(sessionId),

    "miko:observe:live": (sessionId) => services.observe.live(sessionId),

    ...automationHandlers(services, say),
    "miko:usage:summary": (query) => services.usage.summary(query),
    "miko:usage:tasks": (query) => services.usage.tasks(query),
    "miko:usage:task-costs": (query) => services.usage.taskCosts(query),
    "miko:usage:wrapped": (query) => services.usage.wrapped(query),
    "miko:usage:wrapped-refusal": (query) => services.usage.wrappedRefusal(query),
    "miko:usage:reporting": () => services.usage.reporting(),

    "miko:plugins:fetch": (call) => services.pluginFetch(call),
    "miko:sql:query": (request) => services.sql.query(request),
    ...pluginHandlers(services, host, () => outer),
  };

  const { runOf, trail } = createActionTrail(services, options);

  // Each request's guard, before and after reads and trail line (`dispatcher/catalogDispatch.ts`).
  const dispatch = createCatalogDispatch({
    services,
    handlers,
    runOf,
    trail,
    automation,
    viewWindows,
  });

  // A rapid succession of Settings writes is one ordered trail. Without
  // this seam, awaited snapshots can attribute the next write to both calls.
  const changeLines = new ChangeLines(
    (deviceId) => services.devices.list().find((device) => device.id === deviceId)?.name,
  );
  // A large model download must not hold unrelated Settings writes behind it.
  // Its own queue still takes the readiness snapshot after the previous download.
  let voiceTail = Promise.resolve();
  let setupTail = Promise.resolve();
  const commandTails = new Map<string, Promise<void>>();
  /** Each window's own changes, in order (`route`). */
  const windowTails = new Map<string, Promise<void>>();
  // A work request is a device's own, about the conversation it holds; it
  // never touches the action catalog.
  const answerWork = async <C extends WorkInvokeChannel>(
    channel: C,
    rawArgs: unknown,
    actor: CoreActor | undefined,
  ): Promise<InvokeResponse<C>> => {
    if (actor?.kind !== "device")
      throw new Error(`${channel} is asked only by a computer that runs work.`);
    const [request] = parseInvokeRequest(channel, rawArgs);
    // What a computer says of its own sign-ins is not about a task it holds.
    if (channel === "miko:work:sign-in")
      return services.deviceSignIns.step(
        actor.deviceId,
        request as InvokeRequest<"miko:work:sign-in">[0],
      ) as InvokeResponse<C>;
    if (channel === "miko:work:sign-ins")
      return services.deviceSignIns.changed(
        actor.deviceId,
        request as InvokeRequest<"miko:work:sign-ins">[0],
      ) as InvokeResponse<C>;
    if (channel === "miko:work:policy") {
      services.saidPolicies.heard(actor.deviceId, request as InvokeRequest<"miko:work:policy">[0]);
      return { ok: true } as InvokeResponse<C>;
    }
    if (channel === "miko:work:silent") {
      silencesHeard.from(actor.deviceId, request as InvokeRequest<"miko:work:silent">[0]);
      return { ok: true } as InvokeResponse<C>;
    }
    if (channel === "miko:work:memory-stopped")
      return {
        kept: services.memoryStops.heard(
          actor.deviceId,
          request as InvokeRequest<"miko:work:memory-stopped">[0],
        ),
      } as InvokeResponse<C>;
    if (channel === "miko:work:tailscale") {
      const [status, network] = parseInvokeRequest("miko:work:tailscale", rawArgs);
      deviceTailscale.reportedFromWork(actor.deviceId, status, network);
      return { ok: true } as InvokeResponse<C>;
    }
    return services.placed.answer(actor.deviceId, channel, request);
  };

  // A view's watch of a task's browser (docs/task-browser.md, "The view"):
  // the captain's alone, wherever they sit, and its pictures go back to the
  // window or connection that asked.
  const windowIds = new WeakMap<BrowserViewer, string>();
  const recordAside = (cardId: string, fromWindow: string | undefined, viewer: BrowserViewer) => {
    let windowId = fromWindow ?? windowIds.get(viewer);
    if (!windowId) {
      windowId = randomUUID();
      windowIds.set(viewer, windowId);
    }
    services.supervisor.cards.recordAsidePress(cardId, windowId, viewer.deviceId);
  };
  const answerViewer = async (
    channel: CoreInvokeChannel,
    rawArgs: unknown,
    viewer: BrowserViewer,
  ): Promise<unknown> => {
    if (channel === "miko:browsers:frame-mount" || channel === "miko:browsers:frame-unmount")
      return answerBrowserFrames(services, channel, rawArgs, viewer);
    if (channel === "miko:browsers:push-key" || channel === "miko:browsers:push")
      return answerBrowserPush(services, channel, rawArgs, viewer);
    const watched = browserViews.answer(channel, rawArgs, viewer);
    if (watched) return watched;
    if (channel === "miko:own-window:here") {
      parseInvokeRequest("miko:own-window:here", rawArgs);
      if (ownWindow) {
        ownWindow.here(viewer);
        // What the system starts at login, remembered in the folder as the
        // window reads it, each time it opens (storage/startAtLoginRecord.ts).
        void startAtLogin().then(
          (enabled) => recordStartAtLogin(services.paths.userData, enabled),
          () => {},
        );
      }
      return { ok: true };
    }
    if (channel === "miko:own-window:unsent-words") {
      const [holds] = parseInvokeRequest("miko:own-window:unsent-words", rawArgs);
      services.unsentWords.hear(viewer, holds);
      return { ok: true };
    }
    if (channel === "miko:own-window:secret-copy") {
      const [token] = parseInvokeRequest("miko:own-window:secret-copy", rawArgs);
      if (!ownWindow) throw new Error(OWN_WINDOW_ONLY);
      return ownWindow.takeSecretCopy(viewer, token);
    }
    if (channel === "miko:update:hold") {
      // An Update now from an older window, its second argument, waits as Update does.
      const [step] = parseInvokeRequest("miko:update:hold", rawArgs);
      return updateHold(viewer, step);
    }
    if (channel === "miko:call:start") {
      const [input] = parseInvokeRequest("miko:call:start", rawArgs);
      const hear = viewer.hear;
      if (!hear) return { started: false, reason: "failed" };
      return services.calls.start(input, {
        hear,
        onGone: (listener) => viewer.onGone(listener),
        ...callCapabilities(viewer.changes),
        phone: viewer.phone === true,
        device: viewer.device,
      });
    }
    if (channel === "miko:call:audio") {
      const [callId, pcm] = parseInvokeRequest("miko:call:audio", rawArgs);
      services.calls.audio(callId, pcm);
      return { ok: true, heardAt: Math.round(performance.now()) };
    }
    if (channel === "miko:call:card") {
      const [callId, cardId] = parseInvokeRequest("miko:call:card", rawArgs);
      services.calls.card(callId, cardId ?? undefined);
      return { ok: true };
    }
    if (channel === "miko:call:moved") {
      const [callId, moveId, moved] = parseInvokeRequest("miko:call:moved", rawArgs);
      services.calls.moved(callId, moveId, moved);
      return { ok: true };
    }
    if (channel === "miko:call:output") {
      const [callId, output] = parseInvokeRequest("miko:call:output", rawArgs);
      services.calls.output(callId, output);
      return { ok: true };
    }
    if (channel === "miko:call:end") {
      const [callId] = parseInvokeRequest("miko:call:end", rawArgs);
      services.calls.end(callId, "hung-up");
      return { ok: true };
    }
    if (channel === "miko:window:front" || channel === "miko:window:someone-here") {
      const [said] = parseInvokeRequest(channel, rawArgs);
      services.someoneHere[channel === "miko:window:front" ? "front" : "here"](viewer, said);
      return { ok: true };
    }
    const [taskId, size] = parseInvokeRequest("miko:browser:size", rawArgs);
    browserViews.size(viewer, taskId, size);
    return { ok: true };
  };

  const outer = (<C extends CoreInvokeChannel>(
    channel: C,
    rawArgs: unknown,
    actor?: CoreActor,
    viewer?: BrowserViewer,
  ): Promise<InvokeResponse<C>> => {
    if (isWorkInvokeChannel(channel)) return answerWork(channel, rawArgs, actor);
    if (viewer && VIEWER_CHANNELS.has(channel) && (actor ?? { kind: "captain" }).kind === "captain")
      return answerViewer(channel, rawArgs, viewer) as Promise<InvokeResponse<C>>;
    // A paired phone's own word, handed only by that phone (`./phoneAsks.ts`).
    if (isPhoneAsk(channel))
      return answerPhoneAsk(services, channel, rawArgs, actor) as Promise<InvokeResponse<C>>;
    if (channel === "miko:devices:fold")
      return services.computers.foldAsked(rawArgs, actor) as Promise<InvokeResponse<C>>;
    if (channel === "miko:devices:app-follow")
      return services.computers.appFollowAsked(rawArgs, actor) as Promise<InvokeResponse<C>>;
    if (channel === "miko:devices:work-setup")
      return services.computers.workSetupAsked(rawArgs, actor) as Promise<InvokeResponse<C>>;
    if (channel === "miko:view:answer") {
      const [id, answer] = parseInvokeRequest("miko:view:answer", rawArgs);
      return Promise.resolve(viewWindows.answered(id, answer, actor) as InvokeResponse<C>);
    }
    // An address a paired window reached this home at with its key
    // (docs/devices.md, "An address a window gave"): kept as that window's.
    if (channel === "miko:devices:added-address:add") {
      const [address] = parseInvokeRequest("miko:devices:added-address:add", rawArgs);
      if (actor?.kind !== "captain" || !actor.view)
        return Promise.reject(new Error("Only a paired window gives an address."));
      return Promise.resolve(services.devices.addAddress(address, actor.view) as InvokeResponse<C>);
    }
    if (channel === "miko:view:tailscale") {
      const [status, network] = parseInvokeRequest("miko:view:tailscale", rawArgs);
      if (actor?.kind === "captain" && actor.view) {
        deviceTailscale.reportedFromView(actor.view, status, network);
      }
      return Promise.resolve({ ok: true } as InvokeResponse<C>);
    }
    if (actor?.kind === "device")
      return Promise.reject(
        new Error(`${channel} is not a request a computer that runs work asks.`),
      );
    const routed = () => {
      if (viewer && (actor ?? { kind: "captain" }).kind === "captain") {
        if (channel === "miko:cards:minimize") {
          const [cardId, minimized, fromWindow] = parseInvokeRequest(
            "miko:cards:minimize",
            rawArgs,
          );
          if (minimized) recordAside(cardId, fromWindow, viewer);
        } else if (channel === "miko:cards:close") {
          const [cardId, , fromWindow] = parseInvokeRequest("miko:cards:close", rawArgs);
          recordAside(cardId, fromWindow, viewer);
        }
      }
      return route(channel as Exclude<C, WorkInvokeChannel>, rawArgs, actor) as Promise<
        InvokeResponse<C>
      >;
    };
    // The captain's own input names where it came from (docs/devices.md, "Where the captain is").
    const answer = isCaptainInput(channel, actor)
      ? () => services.captainPlaces.during(routed)
      : routed;
    return actor?.kind === "captain" && actor.view
      ? asAView(answer, {
          view: actor.view,
          version: actor.viewVersion,
          changes: actor.viewChanges,
        })
      : answer();
  }) as CoreDispatch;
  return outer;

  function route<C extends Exclude<CoreInvokeChannel, WorkInvokeChannel>>(
    channel: C,
    rawArgs: unknown,
    actor?: ActionActor,
  ): Promise<InvokeResponse<C>> {
    // A read an act runs (Check for updates) writes nothing, so it waits
    // behind no Settings write.
    const lines = catalogLines(channel, actor ?? { kind: "captain" });
    if (invokeContract[channel].effect !== "change" || lines.length === 0)
      return dispatch(channel, rawArgs, actor);
    // The microphone stays open until a call ends, so its end waits behind no Settings write.
    if (channel === "miko:call:end") return dispatch(channel, rawArgs, actor);
    // A sign-in waits on a person for minutes, and nothing in line may hold
    // its first step: it runs at once, in no queue (`waitsOnPerson`).
    if (lines.every((name) => ACTIONS[name].waitsOnPerson))
      return dispatch(channel, rawArgs, actor);
    if (channel === "miko:integrations:configure" && Array.isArray(rawArgs)) {
      const [id, patch] = rawArgs as unknown[];
      if (typeof id === "string" && patch && typeof patch === "object" && "runs" in patch) {
        const result = (commandTails.get(id) ?? Promise.resolve()).then(() =>
          dispatch(channel, rawArgs, actor),
        );
        const settled = result.then(
          () => undefined,
          () => undefined,
        );
        commandTails.set(id, settled);
        void settled.then(() => {
          if (commandTails.get(id) === settled) commandTails.delete(id);
        });
        return result;
      }
    }
    if (channel === "miko:repos:setup") {
      const result = setupTail.then(() => dispatch(channel, rawArgs, actor));
      setupTail = result.then(
        () => undefined,
        () => undefined,
      );
      return result;
    }
    // A change asked of a paired Mac's window, by the first mate or a panel
    // pressed there, waits on that connection, so
    // it holds only that window's other changes, never this computer's.
    const window =
      actor?.kind === "firstmate" || actor?.kind === "captain" ? actor.window : undefined;
    if (window) {
      const result = (windowTails.get(window.deviceId) ?? Promise.resolve()).then(() =>
        dispatch(channel, rawArgs, actor),
      );
      const settled = result.then(
        () => undefined,
        () => undefined,
      );
      windowTails.set(window.deviceId, settled);
      void settled.then(() => {
        if (windowTails.get(window.deviceId) === settled) windowTails.delete(window.deviceId);
      });
      return result;
    }
    if (channel === "miko:voice:ensure-model") {
      const result = voiceTail.then(() => dispatch(channel, rawArgs, actor));
      voiceTail = result.then(
        () => undefined,
        () => undefined,
      );
      return result;
    }
    return changeLines.ask(channel, rawArgs, lines[0] as ActionName, actor, () =>
      dispatch(channel, rawArgs, actor),
    );
  }
}
