import { KEEP_BOTH } from "@shared/firstMateRoles";
import {
  type CoreInvokeChannel,
  type InvokeChannel,
  type InvokeRequest,
  type InvokeResponse,
  invokeContract,
  type PushChannel,
  type PushPayload,
  pushContract,
} from "@shared/ipc";
import { readKeepingUnknown } from "@shared/openLists";
import type { ReadGrant } from "@shared/plugins/frameReads";
import {
  type ReadArgs,
  type ReadEntry,
  type ReadName,
  type ReadResult,
  readCatalog,
} from "@shared/reads";
import { RESOURCE_TASK_USE_DEMAND } from "@shared/resources";
import type { FirstmateApi } from "@shared/windowApi";
import type { z } from "zod";
import { createChangeDoor } from "./changeDoor";
import { createPushHub } from "./pushHub";
import { readableRequest } from "./readableRequest";

function optionalTail<T>(value: T | undefined): [T] | [] {
  return value === undefined ? [] : [value];
}

/**
 * What the window API needs from Electron: `ipcRenderer`'s invoke, on and
 * off. The preload hands it Electron's own; the browser tests hand it the
 * shared fake bridge (tests/browser/bridge.ts), so both build the very same
 * API, validating every answer and push against the contract.
 */
export type BridgeIpc = {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  on(channel: string, handler: (event: unknown, raw: unknown) => void): void;
  off(channel: string, handler: (event: unknown, raw: unknown) => void): void;
};

/** What only Electron's own preload modules can do for the window's page. */
export type BridgeElectron = {
  /** A dropped file's path on disk (`webUtils`). */
  pathForFile(file: File): string;
  /** `plugins.pressForSound` (`webFrame`). */
  pressForSound(): void;
};

/**
 * An answer read against its schema. When this app views a newer home, a
 * member of an open list it does not know is kept as that list's stand-in
 * (`VIEW_OPEN_LISTS`); anything else that breaks the schema still throws.
 */
function readAnswer(schema: z.ZodType, raw: unknown): unknown {
  const parsed = readKeepingUnknown(schema, raw);
  if (!parsed.success) throw parsed.error;
  return parsed.data;
}

/**
 * The board as JSON, serialized once per push however many subscribers ask
 * for it (every subscriber of one push gets the same validated object from
 * the hub). contextBridge copies an object into the page value by value;
 * a string crosses as one value - on a board of a few hundred rows that is
 * most of what a push costs the renderer's main thread.
 */
const boardJson = new WeakMap<object, string>();
function serializedBoard(board: PushPayload<"miko:tasks">): string {
  let json = boardJson.get(board);
  if (json === undefined) {
    json = JSON.stringify(board);
    boardJson.set(board, json);
  }
  return json;
}

/**
 * The one window API (docs/architecture.md section 4) over an IPC. The
 * preload freezes it and exposes it as `window.mikocrew`.
 */
export function createApi(ipc: BridgeIpc, electron: BridgeElectron): FirstmateApi {
  const windowId = crypto.randomUUID();
  /** Every change this page asks for is told to it as it leaves and as it settles (./changeDoor.ts). */
  const changes = createChangeDoor();

  async function invoke<C extends InvokeChannel>(
    channel: C,
    ...args: InvokeRequest<C>
  ): Promise<InvokeResponse<C>> {
    const raw = await changes.send(channel, args, () => ipc.invoke(channel, ...args));
    return readAnswer(invokeContract[channel].response, raw) as InvokeResponse<C>;
  }

  /**
   * A read is a catalog entry over a core channel (src/shared/reads.ts): the
   * entry names the channel and shapes the args, so the frozen API grows by
   * one method rather than one per read. The response is validated against
   * the channel's own schema exactly as a direct invoke would be.
   */
  async function invokeRead(
    name: ReadName,
    args: unknown,
    grant: ReadGrant = {},
    held?: string,
  ): Promise<unknown> {
    const entry: ReadEntry<CoreInvokeChannel, z.ZodType> = readCatalog[name];
    const request = entry.toRequest(entry.args.parse(args) as never, grant, held) as unknown[];
    const raw = await ipc.invoke(entry.channel, ...request);
    return readAnswer(invokeContract[entry.channel].response, raw);
  }

  /** One listener and one validation per push, per channel (./pushHub.ts). */
  const pushes = createPushHub(
    {
      on: (channel, handler) => ipc.on(channel, handler),
      off: (channel, handler) => ipc.off(channel, handler),
    },
    (channel, raw) => {
      const parsed = readKeepingUnknown(pushContract[channel as PushChannel].payload, raw);
      return parsed.success ? { ok: true, value: parsed.data } : { ok: false };
    },
  );

  function subscribe<C extends PushChannel>(
    channel: C,
    listener: (payload: PushPayload<C>) => void,
  ): () => void {
    return pushes.subscribe(channel, (value) => listener(value as PushPayload<C>));
  }

  /** The tokens of this window's fences (`app.fence`), one per ask. */
  let fences = 0;

  return {
    changes: { follow: (listener) => changes.follow(listener) },
    files: {
      // The path comes from Electron's own `webUtils.getPathForFile` on the
      // File itself (the old `File.path` is gone); a generated File - pasted
      // from the clipboard - has none, and answers so rather than inventing one.
      dropped: async (file) => {
        let path = "";
        try {
          path = electron.pathForFile(file);
        } catch {
          path = "";
        }
        return path ? invoke("miko:files:inspect", path) : { kind: "no-path" as const };
      },
      choose: () => invoke("miko:files:choose"),
    },
    app: {
      healthcheck: () => invoke("miko:app:healthcheck"),
      firstRun: () => invoke("miko:app:first-run"),
      noteCrewWord: (word) => invoke("miko:app:first-run:crew-word", word),
      openExternal: (url) => invoke("miko:app:open-external", url),
      chooseFolder: (startAt) =>
        startAt === undefined
          ? invoke("miko:app:choose-folder")
          : invoke("miko:app:choose-folder", startAt),
      chooseFile: (startAt) =>
        startAt === undefined
          ? invoke("miko:app:choose-file")
          : invoke("miko:app:choose-file", startAt),
      savePicture: (name, png) => invoke("miko:app:save-picture", name, png),
      startHere: () => invoke("miko:app:start-here"),
      startDetails: (action) => invoke("miko:app:start-details", action),
      restartCommand: () => invoke("miko:app:restart-command"),
      stopCommand: () =>
        readableRequest("miko:app:stop-command", () => invoke("miko:app:stop-command")),
      quit: () => invoke("miko:app:quit"),
      resetScope: () => invoke("miko:app:reset-scope"),
      reset: () => readableRequest("miko:app:reset", () => invoke("miko:app:reset")),
      controlWindow: (control) => invoke("miko:window:control", control),
      windowState: () => invoke("miko:window:state"),
      solidWindow: (solid) => invoke("miko:window:solid", solid),
      browserMenu: () => invoke("miko:window:browser-menu"),
      copy: () => invoke("miko:window:copy"),
      onWindowState: (listener) => subscribe("miko:window:state", listener),
      windowParked: () => invoke("miko:window:parked"),
      onWindowParked: (listener) => subscribe("miko:window:parked", listener),
      onSaveUnconfirmed: (listener) => subscribe("miko:save:unconfirmed", () => listener()),
      presence: () => invoke("miko:window:presence"),
      onPresence: (listener) => subscribe("miko:window:presence", listener),
      idle: () => invoke("miko:window:idle"),
      // Main pushes the fence's token back behind every push it sent this
      // window before, so it resolves once they have all arrived. A fence that
      // cannot be asked holds nothing: what waits on it goes on as before.
      fence: () =>
        new Promise<void>((resolve) => {
          const token = ++fences;
          const off = subscribe("miko:window:fence", (payload) => {
            if (payload.token !== token) return;
            off();
            resolve();
          });
          invoke("miko:window:fence", token).catch(() => {
            off();
            resolve();
          });
        }),
    },
    conversation: {
      send: (text) => invoke("miko:converse", text),
      lastTurn: () => invoke("miko:conversation:last-turn"),
      state: () => invoke("miko:conversation:state"),
      thread: (request) => invoke("miko:conversation:thread", request),
      takeBack: (askId) => invoke("miko:conversation:take-back", { askId }),
      onTurn: (listener) => subscribe("miko:firstmate:turn", ({ turn }) => listener(turn)),
      interrupt: (turnId) => invoke("miko:firstmate:interrupt", { turnId }),
      tryAgain: (askId) => invoke("miko:firstmate:try-again", { askId }),
      sentPicture: (owner, number) => invoke("miko:pictures:sent", owner, number),
    },
    task: {
      abort: (taskId) => invoke("miko:task:abort", taskId),
      delete: (taskId) => invoke("miko:task:delete", taskId),
      run: (taskId, op, review, from) =>
        from
          ? invoke("miko:task:run", taskId, op, review, from)
          : review
            ? invoke("miko:task:run", taskId, op, review)
            : invoke("miko:task:run", taskId, op),
      closeDone: (taskId) => invoke("miko:task:close-done", taskId),
      pin: (taskId, pinned, from) =>
        from
          ? invoke("miko:task:pin", taskId, pinned, from)
          : invoke("miko:task:pin", taskId, pinned),
      tags: (taskId, tagIds) => invoke("miko:task:tags", taskId, tagIds),
      moveOptions: (taskId) => invoke("miko:task:move-options", taskId),
      move: (taskId, to, options) =>
        options
          ? invoke("miko:task:move", taskId, to, options)
          : invoke("miko:task:move", taskId, to),
      steer: (taskId, text, more) =>
        readableRequest("miko:task:steer", () =>
          more
            ? invoke("miko:task:steer", taskId, text, more)
            : invoke("miko:task:steer", taskId, text),
        ),
      interrupt: (taskId) => invoke("miko:task:interrupt", taskId),
      switchModel: (taskId, to) => invoke("miko:task:switch-model", taskId, to),
      switchOptions: (taskId) => invoke("miko:task:switch-options", taskId),
      switchEffort: (taskId, to) => invoke("miko:task:switch-effort", taskId, to),
    },
    automation: {
      list: () => invoke("miko:automation:list"),
      preview: (spec, options) =>
        options
          ? invoke("miko:automation:preview", spec, options)
          : invoke("miko:automation:preview", spec),
      watchPreview: (spec, options) =>
        options
          ? invoke("miko:automation:watch-preview", spec, options)
          : invoke("miko:automation:watch-preview", spec),
      save: (rule) =>
        readableRequest("miko:automation:save", () => invoke("miko:automation:save", rule)),
      setState: (id, change) =>
        readableRequest("miko:automation:state", () => invoke("miko:automation:state", id, change)),
      apply: (id, commit) =>
        readableRequest("miko:automation:apply", () => invoke("miko:automation:apply", id, commit)),
      saveNotes: (id, text) =>
        readableRequest("miko:automation:notes-save", () =>
          invoke("miko:automation:notes-save", id, text),
        ),
      setLabels: (id, labels) =>
        readableRequest("miko:automation:labels", () =>
          invoke("miko:automation:labels", id, labels),
        ),
      pauseAll: () => invoke("miko:automation:pause-all"),
      delete: (id) => invoke("miko:automation:delete", id),
      kept: () => invoke("miko:automation:kept"),
      checkKept: (id) =>
        readableRequest("miko:automation:kept-check", () =>
          invoke("miko:automation:kept-check", id),
        ),
      removeKept: (id) =>
        readableRequest("miko:automation:kept-remove", () =>
          invoke("miko:automation:kept-remove", id),
        ),
      forgetKept: (id) =>
        readableRequest("miko:automation:kept-forget", () =>
          invoke("miko:automation:kept-forget", id),
        ),
    },
    repos: {
      setup: (spec, accounts) =>
        readableRequest("miko:repos:setup", () =>
          accounts?.length
            ? invoke("miko:repos:setup", spec, accounts)
            : invoke("miko:repos:setup", spec),
        ),
      offerFolder: (path) => invoke("miko:repos:offer-folder", path),
      removal: (repoId) => invoke("miko:repos:removal", repoId),
      remove: (repoId) =>
        readableRequest("miko:repos:remove", () => invoke("miko:repos:remove", repoId)),
      move: (repoIds, target) =>
        readableRequest("miko:repos:move", () => invoke("miko:repos:move", repoIds, target)),
      list: () => invoke("miko:repos:list"),
      configure: (repoId, changes) =>
        readableRequest("miko:repos:configure", () =>
          invoke("miko:repos:configure", repoId, changes),
        ),
      batchNameFiles: (repoId, name) =>
        readableRequest("miko:repos:batch-name-files", () =>
          invoke("miko:repos:batch-name-files", repoId, name),
        ),
      applyFileSettings: (repoId, commit) =>
        readableRequest("miko:repos:apply-file-settings", () =>
          invoke("miko:repos:apply-file-settings", repoId, commit),
        ),
      batchAnswer: (repoId, answer) =>
        readableRequest("miko:repos:batch-answer", () =>
          invoke("miko:repos:batch-answer", repoId, answer),
        ),
      folder: () => invoke("miko:repos:folder"),
      setFolder: (path) =>
        readableRequest("miko:repos:folder:set", () => invoke("miko:repos:folder:set", path)),
    },
    keyboard: {
      onCommand: (listener) => subscribe("miko:keyboard:command", listener),
      onMove: (listener) => subscribe("miko:keyboard:move", listener),
      onTaken: (listener) => subscribe("miko:keyboard:taken", () => listener()),
      run: (command) => invoke("miko:keyboard:run", command),
      keymap: () => invoke("miko:keyboard:keymap"),
      onKeymap: (listener) => subscribe("miko:keyboard:keymap", listener),
      save: (keymap) =>
        readableRequest("miko:keyboard:save", () => invoke("miko:keyboard:save", keymap)),
      setPanels: (panels) =>
        invoke(
          "miko:keyboard:panels",
          panels.map(({ words, ...command }) => ({
            ...command,
            keys: [...command.keys],
            ...(words ? { words: [...words] } : {}),
          })),
        ),
      offer: (press, frame) => invoke("miko:keyboard:offer", press, frame),
      send: (press, frame, asked) => invoke("miko:keyboard:send", press, frame, asked),
      letterCommandRan: () => invoke("miko:keyboard:letter-ran"),
      record: (recording) => invoke("miko:keyboard:record", recording),
      onRecorded: (listener) => subscribe("miko:keyboard:recorded", listener),
      reminders: () => invoke("miko:keyboard:reminders"),
      onReminders: (listener) => subscribe("miko:keyboard:reminders", listener),
      setReminders: (on) => invoke("miko:keyboard:reminders:set", on),
      onNext: (listener) => subscribe("miko:keyboard:next", ({ next }) => listener(next)),
    },
    cardOverlay: {
      settings: () => invoke("miko:overlay:settings"),
      onSettings: (listener) => subscribe("miko:overlay:settings", listener),
      set: (next) => invoke("miko:overlay:settings:set", next),
      start: () => invoke("miko:overlay:start"),
      ready: (cards) => invoke("miko:overlay:ready", { cards }),
      hide: () => invoke("miko:overlay:hide"),
      pointer: (over) => invoke("miko:overlay:pointer", over),
      shape: (boxes) => invoke("miko:overlay:shape", boxes),
      wide: (wide) => invoke("miko:overlay:wide", wide),
      onLeave: (listener) => subscribe("miko:overlay:leave", () => listener()),
      handBack: (lent) => invoke("miko:overlay:hand-back", lent),
      onLendAsk: (listener) => subscribe("miko:composer:lend-ask", ({ ask }) => listener(ask)),
      lend: (lent) => invoke("miko:composer:lent", lent),
      onHandBack: (listener) => subscribe("miko:composer:hand-back", listener),
      onKept: (listener) => subscribe("miko:composer:kept", () => listener()),
      takeKept: () => invoke("miko:composer:take-kept"),
      keep: (draft) => invoke("miko:composer:keep", draft),
    },
    devices: {
      adminStep: (source) => invoke("miko:admin-step:read", source),
      runAdminStep: (offer, password) => {
        try {
          return invoke("miko:admin-step:run", offer, password);
        } finally {
          // Electron serializes invoke arguments before returning the promise.
          password.fill(0);
        }
      },
      shown: () => invoke("miko:devices:shown"),
      list: () => invoke("miko:devices:list"),
      invite: (request) =>
        readableRequest("miko:devices:invite", () => invoke("miko:devices:invite", request)),
      stop: (linkId) => invoke("miko:devices:stop", linkId),
      add: (address, options) =>
        readableRequest("miko:devices:add", () => invoke("miko:devices:add", address, options)),
      update: (deviceId, options) =>
        readableRequest("miko:devices:update", () =>
          invoke("miko:devices:update", deviceId, options),
        ),
      remove: (deviceId, when) =>
        readableRequest("miko:devices:remove", () => invoke("miko:devices:remove", deviceId, when)),
      ownName: () => invoke("miko:devices:own-name"),
      rename: (target, name) =>
        readableRequest("miko:devices:rename", () => invoke("miko:devices:rename", target, name)),
      setAbility: (deviceId, ability, on) =>
        readableRequest("miko:devices:set-ability", () =>
          invoke("miko:devices:set-ability", deviceId, ability, on),
        ),
      setScheduler: (computerId, on, startWaiting) =>
        readableRequest("miko:devices:set-scheduler", () =>
          invoke("miko:devices:set-scheduler", computerId, on, startWaiting),
        ),
      setHours: (target, hours) =>
        readableRequest("miko:devices:set-hours", () =>
          invoke("miko:devices:set-hours", target, hours),
        ),
      keep: (deviceId) =>
        readableRequest("miko:devices:keep", () => invoke("miko:devices:keep", deviceId)),
      updateLater: (deviceId) =>
        readableRequest("miko:devices:update-later", () =>
          invoke("miko:devices:update-later", deviceId),
        ),
      restart: (deviceId) =>
        readableRequest("miko:devices:restart", () => invoke("miko:devices:restart", deviceId)),
      carryOn: (from, to) =>
        readableRequest("miko:devices:carry-on", () => invoke("miko:devices:carry-on", from, to)),
      homeMove: {
        ready: (deviceId, leave, address) =>
          address
            ? invoke("miko:home-move:ready", deviceId, leave ?? KEEP_BOTH, address)
            : leave
              ? invoke("miko:home-move:ready", deviceId, leave)
              : invoke("miko:home-move:ready", deviceId),
        start: (deviceId, leave, address, startAtLogin) =>
          startAtLogin !== undefined
            ? invoke(
                "miko:home-move:start",
                deviceId,
                leave ?? KEEP_BOTH,
                address ?? null,
                startAtLogin,
              )
            : address
              ? invoke("miko:home-move:start", deviceId, leave ?? KEEP_BOTH, address)
              : leave
                ? invoke("miko:home-move:start", deviceId, leave)
                : invoke("miko:home-move:start", deviceId),
        now: () => invoke("miko:home-move:now"),
        cancel: () => invoke("miko:home-move:cancel"),
        startHere: () => invoke("miko:home-move:start-here"),
        lookForSpace: (deviceId, line) => invoke("miko:home-move:look-for-space", deviceId, line),
        onProgress: (listener) => subscribe("miko:home-move:progress", listener),
      },
      standby: {
        list: () => invoke("miko:standby:list"),
        savedAddresses: (deviceId) => invoke("miko:standby:saved-addresses", deviceId),
        name: (deviceId, on) =>
          readableRequest("miko:standby:name", () => invoke("miko:standby:name", deviceId, on)),
        keepSecrets: (deviceId) => invoke("miko:standby:keep-secrets", deviceId),
        ready: (deviceId) => invoke("miko:standby:ready", deviceId),
        keepHome: (choice) => invoke("miko:standby:keep-home", choice),
        onViews: (listener) => subscribe("miko:standby:views", listener),
      },
      tryAgain: (deviceId) =>
        readableRequest("miko:devices:try-again", () => invoke("miko:devices:try-again", deviceId)),
      changeAddress: (deviceId, address) =>
        readableRequest("miko:devices:change-address", () =>
          invoke("miko:devices:change-address", deviceId, address),
        ),
      browsers: {
        list: () => invoke("miko:browsers:list"),
        invite: () => invoke("miko:browsers:invite"),
        stop: (handle) => invoke("miko:browsers:stop", handle),
        remove: (browserId) => invoke("miko:browsers:remove", browserId),
        tailscaleCertificate: () => invoke("miko:browsers:tailscale-certificate"),
        tailscalePermission: () => invoke("miko:browsers:tailscale-permission"),
        anyDevice: (asked) => invoke("miko:browsers:any-device", asked),
        onBrowsers: (listener) => subscribe("miko:browsers", listener),
        notificationsHere: () => invoke("miko:browsers:notifications-here"),
        notifyHere: () => invoke("miko:browsers:notify-here"),
      },
      onDevices: (listener) => subscribe("miko:devices", listener),
      onResources: (listener) => subscribe("miko:computers:resources", listener),
      resourcesForUse: () => invoke("miko:computers:resources", RESOURCE_TASK_USE_DEMAND),
      directions: () => invoke("miko:computers:directions"),
      containerApps: (deviceId, guests) =>
        invoke("miko:computers:container-apps", deviceId, ...(guests ? [guests] : [])),
      nearby: (watching) => invoke("miko:devices:nearby", watching),
      onNearby: (listener) => subscribe("miko:devices:nearby", listener),
      addresses: () => invoke("miko:devices:addresses"),
      macPrompt: (taskId) =>
        taskId ? invoke("miko:devices:mac-prompt", taskId) : invoke("miko:devices:mac-prompt"),
      stopCommand: (taskId, token) => invoke("miko:devices:stop-command", taskId, token),
      macQuestions: () => invoke("miko:devices:mac-questions"),
      screenSharing: (computerId) =>
        computerId
          ? invoke("miko:devices:screen-sharing", computerId)
          : invoke("miko:devices:screen-sharing"),
      onAddresses: (listener) => subscribe("miko:devices:addresses", listener),
      tailscale: () => invoke("miko:devices:tailscale:get"),
      tailscaleDevices: () => invoke("miko:devices:tailscale:devices"),
      setTailscale: (enabled: boolean, target?: string) =>
        readableRequest("miko:devices:tailscale:set", () =>
          invoke(
            "miko:devices:tailscale:set",
            target ? { enabled, deviceId: target } : { enabled },
          ),
        ),
      logoutTailscale: (target?: string) =>
        readableRequest("miko:devices:tailscale:logout", () =>
          target
            ? invoke("miko:devices:tailscale:logout", { deviceId: target })
            : invoke("miko:devices:tailscale:logout"),
        ),
      onTailscale: (listener) => subscribe("miko:devices:tailscale", listener),
      onTailscaleDevices: (listener) => subscribe("miko:devices:tailscale:devices", listener),
      localTailscale: () => invoke("miko:devices:local-tailscale:get"),
      setLocalTailscale: (enabled) => invoke("miko:devices:local-tailscale:set", { enabled }),
      logoutLocalTailscale: () => invoke("miko:devices:local-tailscale:logout"),
      onLocalTailscale: (listener) => subscribe("miko:devices:local-tailscale", listener),
      setAddress: (address) =>
        readableRequest("miko:devices:address:set", () =>
          invoke("miko:devices:address:set", address),
        ),
      removeAddedAddress: (address) =>
        readableRequest("miko:devices:added-address:remove", () =>
          invoke("miko:devices:added-address:remove", address),
        ),
      reachAt: (address) =>
        readableRequest("miko:devices:reach-at", () => invoke("miko:devices:reach-at", address)),
      runsOn: (repoId, deviceId) =>
        readableRequest("miko:devices:runs-on", () =>
          invoke("miko:devices:runs-on", repoId, deviceId),
        ),
      thisMac: () => invoke("miko:devices:this-mac"),
      onThisMac: (listener) => subscribe("miko:devices:this-mac", listener),
      join: (link) => invoke("miko:devices:join", link),
      joinAt: (address, options) => invoke("miko:devices:join-at", address, options),
      homeAt: (address, options) => invoke("miko:devices:home-at", address, options),
      cancelHomeAt: (address) => invoke("miko:devices:home-at-cancel", address),
      joinHeld: (choice) => invoke("miko:devices:join-held", choice),
      leave: (id) =>
        id === undefined ? invoke("miko:devices:leave") : invoke("miko:devices:leave", id),
      firstMates: () => invoke("miko:devices:first-mates"),
      onFirstMates: (listener) => subscribe("miko:devices:first-mates", listener),
      showFirstMate: (id) => invoke("miko:devices:show-first-mate", id),
      takeOver: (firstMate) => invoke("miko:devices:take-over", firstMate),
      setUpWork: () => invoke("miko:devices:set-up-work"),
      setUpHere: (reads) => invoke("miko:devices:set-up-here", reads),
      openSharing: () => invoke("miko:devices:open-sharing"),
      followAdded: () => invoke("miko:devices:follow-added"),
      controlFromHere: () => invoke("miko:devices:control-from-here"),
      fixWork: (deviceId) =>
        readableRequest("miko:devices:fix-work", () => invoke("miko:devices:fix-work", deviceId)),
      updateApp: (deviceId) =>
        readableRequest("miko:devices:update-app", () =>
          invoke("miko:devices:update-app", deviceId),
        ),
      signIns: () => invoke("miko:devices:sign-ins"),
      onSignIns: (listener) => subscribe("miko:devices:sign-ins", listener),
      onSignIn: (listener) => subscribe("miko:devices:sign-in", listener),
    },
    cards: {
      list: () => invoke("miko:cards:list"),
      sync: (version) => invoke("miko:cards:sync", version),
      act: (cardId, actionId, source, value, submission) =>
        readableRequest("miko:cards:act", () =>
          invoke("miko:cards:act", cardId, actionId, source, value, submission),
        ),
      minimize: (cardId, minimized) =>
        readableRequest("miko:cards:minimize", () =>
          minimized
            ? invoke("miko:cards:minimize", cardId, true, windowId)
            : invoke("miko:cards:minimize", cardId, false),
        ),
      show: (cardId) => invoke("miko:cards:show", cardId),
      places: () => invoke("miko:cards:places"),
      close: (cardId, submission) =>
        readableRequest("miko:cards:close", () =>
          invoke("miko:cards:close", cardId, submission, windowId),
        ),
      noteDone: (cardId, submission, value) =>
        readableRequest("miko:cards:note-done", () =>
          value
            ? invoke("miko:cards:note-done", cardId, submission, value)
            : invoke("miko:cards:note-done", cardId, submission),
        ),
      onCards: (listener) => subscribe("miko:cards", listener),
      seen: (cardId, offerId) => invoke("miko:cards:seen", cardId, offerId),
      seenUpdate: (cardId, lifecycleId, updateId) =>
        invoke("miko:cards:seen-update", cardId, lifecycleId, updateId),
      thread: (cardId) => invoke("miko:cards:thread", cardId),
      drafts: () => invoke("miko:cards:drafts"),
      reviewModels: (cardId, actionId) => invoke("miko:cards:review-models", cardId, actionId),
      buildMenu: (cardId, actionId, computer) =>
        invoke("miko:cards:build-menu", cardId, actionId, computer),
      draft: (cardId, change) => invoke("miko:cards:draft", cardId, change),
      past: (cardId) => invoke("miko:cards:past", cardId),
      showPast: (cardId) => invoke("miko:cards:show-past", cardId),
      openPage: (cardId) => invoke("miko:cards:open-page", cardId),
      data: (name) => invoke("miko:cards:data", name),
      library: (name, offset, length) => invoke("miko:cards:library", name, offset, length),
      log: (fileName) => invoke("miko:cards:log", fileName),
      picture: (name) => invoke("miko:cards:picture", name),
      saveFile: (cardId, fileId) =>
        readableRequest("miko:cards:save-file", () =>
          invoke("miko:cards:save-file", cardId, fileId),
        ),
      savePicture: (name, source) => invoke("miko:cards:save-picture", name, source),
      viewFile: (cardId, fileId) => invoke("miko:cards:view-file", cardId, fileId),
      viewPiece: (viewId, offset) => invoke("miko:cards:view-piece", viewId, offset),
      closeView: (viewId) => invoke("miko:cards:view-close", viewId),
      savedFiles: (cardId, fileIds) => invoke("miko:cards:saved-files", cardId, fileIds),
      openSavedFile: (cardId, fileId) => invoke("miko:cards:open-saved-file", cardId, fileId),
      saveTaskFiles: (taskId, files, name) =>
        readableRequest("miko:cards:save-task-files", () =>
          invoke("miko:cards:save-task-files", taskId, files, name),
        ),
      savedTaskFiles: (taskId, files) => invoke("miko:cards:saved-task-files", taskId, files),
      openTaskFolder: (taskId) => invoke("miko:cards:open-task-folder", taskId),
      saveFiles: (cardId, fileIds, name) =>
        readableRequest("miko:cards:save-files", () =>
          invoke("miko:cards:save-files", cardId, fileIds, name),
        ),
      reply: (cardId, payload, submission) =>
        readableRequest("miko:cards:reply", () =>
          invoke("miko:cards:reply", cardId, payload, submission),
        ),
      onThread: (listener) => subscribe("miko:cards:thread", listener),
      onDraft: (listener) => subscribe("miko:cards:draft", listener),
      takeNotified: () => invoke("miko:cards:take-notified"),
      onNotified: (listener) => subscribe("miko:cards:notified", () => listener()),
    },
    events: {
      on: (listener) => {
        // Keep the single-event carrier for a core/connection that sends it;
        // this desktop's transport sends a pass's events together.
        const single = subscribe("miko:event", listener);
        const batch = subscribe("miko:events", (events) => {
          for (const event of events) {
            try {
              listener(event);
            } catch (error) {
              queueMicrotask(() => {
                throw error;
              });
            }
          }
        });
        return () => {
          single();
          batch();
        };
      },
    },
    feed: {
      recent: () => invoke("miko:feed:recent"),
    },
    crew: {
      counts: () => invoke("miko:crew:counts"),
    },
    tasks: {
      board: (read) => (read ? invoke("miko:tasks:board", read) : invoke("miko:tasks:board")),
      detail: (taskId) => invoke("miko:tasks:detail", taskId),
      opened: (taskId) => invoke("miko:tasks:opened", taskId),
      crewmateResult: (taskId, ref) => invoke("miko:tasks:crewmate:result", taskId, ref),
      crewmatePicture: (taskId, ref) => invoke("miko:tasks:crewmate:picture", taskId, ref),
      secret: (taskId, ask) => invoke("miko:tasks:secret", taskId, ask),
      onBoard: (listener) => subscribe("miko:tasks", listener),
      onBoardJson: (listener) =>
        subscribe("miko:tasks", (board) => listener(serializedBoard(board))),
      onBoardDelta: (listener) => subscribe("miko:tasks:delta", listener),
    },
    browser: {
      watch: (taskId) => invoke("miko:browser:watch", taskId),
      unwatch: (taskId) => invoke("miko:browser:unwatch", taskId),
      onFrame: (listener) => subscribe("miko:browser:frame", listener),
      stop: (taskId) => invoke("miko:browser:stop", taskId),
      reopen: (taskId) => invoke("miko:browser:reopen", taskId),
      places: (taskId) => invoke("miko:browser:places", taskId),
      take: (taskId, handle) => invoke("miko:browser:take", taskId, handle),
      ask: (taskId, handle, id, answer) => invoke("miko:browser:ask", taskId, handle, id, answer),
      return: (taskId, handle, options) =>
        options
          ? invoke("miko:browser:return", taskId, handle, options)
          : invoke("miko:browser:return", taskId, handle),
      signIns: () => invoke("miko:browser:sign-ins"),
      allowAutomaticSignIn: (site, id, automatic, deviceId) =>
        readableRequest("miko:browser:sign-ins:automatic", () =>
          deviceId
            ? invoke("miko:browser:sign-ins:automatic", site, id, automatic, deviceId)
            : invoke("miko:browser:sign-ins:automatic", site, id, automatic),
        ),
      addLogin: (site, username, password, automatic) =>
        readableRequest("miko:browser:sign-ins:add-login", () =>
          invoke("miko:browser:sign-ins:add-login", site, username, password, automatic),
        ),
      removeSignIn: (site, deviceId) =>
        readableRequest("miko:browser:sign-ins:remove", () =>
          deviceId
            ? invoke("miko:browser:sign-ins:remove", site, deviceId)
            : invoke("miko:browser:sign-ins:remove", site),
        ),
      removeAllSignIns: (deviceId) =>
        readableRequest("miko:browser:sign-ins:remove-all", () =>
          deviceId
            ? invoke("miko:browser:sign-ins:remove-all", deviceId)
            : invoke("miko:browser:sign-ins:remove-all"),
        ),
      privateSites: () => invoke("miko:browser:private-sites"),
      addPrivateSite: (site) => invoke("miko:browser:private-sites:add", site),
      removePrivateSite: (site) => invoke("miko:browser:private-sites:remove", site),
      onPrivateSites: (listener) => subscribe("miko:browser:private-sites", listener),
      input: (taskId, input) =>
        readableRequest("miko:browser:input", () => invoke("miko:browser:input", taskId, input)),
      size: (taskId, size) => invoke("miko:browser:size", taskId, size),
    },
    projects: {
      list: () => invoke("miko:projects:list"),
      rename: (projectId, name) =>
        readableRequest("miko:projects:rename", () =>
          invoke("miko:projects:rename", projectId, name),
        ),
      tags: (change) =>
        readableRequest("miko:projects:tags", () => invoke("miko:projects:tags", change)),
      tagChecks: (read) =>
        read ? invoke("miko:projects:tag-checks", read) : invoke("miko:projects:tag-checks"),
      tagCheck: (change) =>
        readableRequest("miko:projects:tag-check", () => invoke("miko:projects:tag-check", change)),
      suggestTags: (request) => invoke("miko:projects:suggest-tags", request),
    },
    quota: {
      snapshot: () => invoke("miko:quota:snapshot"),
      refresh: () => readableRequest("miko:quota:refresh", () => invoke("miko:quota:refresh")),
      opened: () => invoke("miko:quota:opened"),
      models: () => invoke("miko:quota:models"),
      onSnapshot: (listener) => subscribe("miko:quota", listener),
    },
    settings: {
      getRouting: () => invoke("miko:settings:routing:get"),
      setRouting: (settings) =>
        readableRequest("miko:settings:routing:set", () =>
          invoke("miko:settings:routing:set", settings),
        ),
      getFirstmateModel: () => invoke("miko:settings:firstmate-model:get"),
      setFirstmateModel: (model) =>
        readableRequest("miko:settings:firstmate-model:set", () =>
          invoke("miko:settings:firstmate-model:set", model),
        ),
      getFirstmateAccount: () => invoke("miko:settings:firstmate-account:get"),
      setFirstmateAccount: (accountId) =>
        readableRequest("miko:settings:firstmate-account:set", () =>
          invoke("miko:settings:firstmate-account:set", accountId),
        ),
      getLocalOrchestrator: () => invoke("miko:settings:local-orchestrator:get"),
      setLocalOrchestrator: (setting) =>
        readableRequest("miko:settings:local-orchestrator:set", () =>
          invoke("miko:settings:local-orchestrator:set", setting),
        ),
      onDictation: (listener) => subscribe("miko:settings:dictation", listener),
      getDictation: () => invoke("miko:settings:dictation:get"),
      setDictation: (setting) =>
        readableRequest("miko:settings:dictation:set", () =>
          invoke("miko:settings:dictation:set", setting),
        ),
      getRunbooks: () => invoke("miko:settings:runbooks:get"),
      runbookFiles: (id) =>
        invoke(
          "miko:runbooks:files",
          id === undefined ? { kind: "personal" } : { kind: "builtin", id },
        ),
      readRunbook: (id, file, offset) =>
        invoke(
          "miko:runbooks:read",
          id === undefined ? { kind: "personal" } : { kind: "builtin", id },
          file,
          offset,
        ),
      openRunbooksFolder: () => invoke("miko:app:open-runbook-folder", { kind: "personal" }),
      viewRunbook: (id) => invoke("miko:app:open-runbook-folder", { kind: "builtin", id }),
      setRunbook: (id, enabled) =>
        readableRequest("miko:settings:runbooks:set", () =>
          invoke("miko:settings:runbooks:set", id, enabled),
        ),
      applyRunbook: (id, commit) =>
        readableRequest("miko:settings:runbooks:apply", () =>
          invoke("miko:settings:runbooks:apply", id, commit),
        ),
      getProjectPanels: () => invoke("miko:settings:project-panels:get"),
      setProjectPanel: (id, enabled) =>
        readableRequest("miko:settings:project-panels:set", () =>
          invoke("miko:settings:project-panels:set", id, enabled),
        ),
      applyProjectPanel: (id, commit) =>
        readableRequest("miko:settings:project-panels:apply", () =>
          invoke("miko:settings:project-panels:apply", id, commit),
        ),
      removeRunbook: (id) =>
        readableRequest("miko:settings:runbooks:remove", () =>
          invoke("miko:settings:runbooks:remove", id),
        ),
      share: (item) =>
        readableRequest("miko:settings:share", () => invoke("miko:settings:share", item)),
      onAddedChange: (listener) => subscribe("miko:settings:added:changed", listener),
      getAddedPanels: () => invoke("miko:settings:added-panels:get"),
      removeAddedPanel: (id) =>
        readableRequest("miko:settings:added-panels:remove", () =>
          invoke("miko:settings:added-panels:remove", id),
        ),
      updateAdded: (id) =>
        readableRequest("miko:settings:added:update", () =>
          invoke("miko:settings:added:update", id),
        ),
      turnAddedOn: (id) =>
        readableRequest("miko:settings:added:turn-on", () =>
          invoke("miko:settings:added:turn-on", id),
        ),
      getPersonalResources: () => invoke("miko:settings:personal-resources:get"),
      setPersonalResources: (enabled) =>
        readableRequest("miko:settings:personal-resources:set", () =>
          invoke("miko:settings:personal-resources:set", enabled),
        ),
      getCrewActions: () => invoke("miko:settings:crew-actions:get"),
      setCrewActions: (pick) =>
        readableRequest("miko:settings:crew-actions:set", () =>
          invoke("miko:settings:crew-actions:set", pick),
        ),
      getHooks: () => invoke("miko:settings:hooks:get"),
      changeHooks: (change) =>
        readableRequest("miko:settings:hooks:change", () =>
          invoke("miko:settings:hooks:change", change),
        ),
      readHookFile: (id, sha256) => invoke("miko:settings:hooks:file", id, sha256),
      getSummaryPoint: () => invoke("miko:settings:summary-point:get"),
      setSummaryPoint: (point) => invoke("miko:settings:summary-point:set", point),
      getImageGeneration: () => invoke("miko:settings:image-generation:get"),
      setImageGeneration: (row, allowed) =>
        invoke("miko:settings:image-generation:set", row, allowed),
      getVideoGeneration: () => invoke("miko:settings:video-generation:get"),
      setVideoGeneration: (change) => invoke("miko:settings:video-generation:set", change),
      getWebSearch: () => invoke("miko:settings:web-search:get"),
      setWebSearch: (row, allowed) => invoke("miko:settings:web-search:set", row, allowed),
      addWebSearchService: (service, key) => invoke("miko:settings:web-search:add", service, key),
      removeWebSearchService: (service) => invoke("miko:settings:web-search:remove", service),
      getCostLimit: () => invoke("miko:settings:cost-limit:get"),
      setCostLimit: (limit) =>
        readableRequest("miko:settings:cost-limit:set", () =>
          invoke("miko:settings:cost-limit:set", limit),
        ),
      getUsageConnection: () => invoke("miko:settings:usage-connection:get"),
      saveUsageConnection: (input) => invoke("miko:settings:usage-connection:save", input),
      removeUsageConnection: () =>
        readableRequest("miko:settings:usage-connection:remove", () =>
          invoke("miko:settings:usage-connection:remove"),
        ),
      getUsageWrappedRefusal: (query) => invoke("miko:usage:wrapped-refusal", query),
      getNotifications: () => invoke("miko:settings:notifications:get"),
      setNotifications: (enabled) =>
        readableRequest("miko:settings:notifications:set", () =>
          invoke("miko:settings:notifications:set", enabled),
        ),
      getAppearance: () => invoke("miko:settings:appearance:get"),
      setAppearance: (appearance) =>
        readableRequest("miko:settings:appearance:set", () =>
          invoke("miko:settings:appearance:set", appearance),
        ),
      removeOwn: (removal) =>
        readableRequest("miko:settings:own-list:remove", () =>
          invoke("miko:settings:own-list:remove", removal),
        ),
      getLayout: () => invoke("miko:settings:layout:get"),
      setLayout: (layout, move) => invoke("miko:settings:layout:set", layout, move),
      setPanels: (enabled) =>
        readableRequest("miko:settings:panels:set", () =>
          invoke("miko:settings:panels:set", enabled),
        ),
      getPreferences: () => invoke("miko:shell:preferences"),
      onPreferences: (listener) => subscribe("miko:shell:preferences", listener),
      getSharing: () => invoke("miko:settings:sharing:get"),
      setSharing: (channel, enabled) =>
        readableRequest("miko:settings:sharing:set", () =>
          invoke("miko:settings:sharing:set", channel, enabled),
        ),
      markSharingViewed: (channel) =>
        readableRequest("miko:settings:sharing:viewed", () =>
          invoke("miko:settings:sharing:viewed", channel),
        ),
      sharingPreview: () => invoke("miko:settings:sharing:preview"),
      answerSharingAsk: (answer) =>
        readableRequest("miko:settings:sharing:ask", () =>
          invoke("miko:settings:sharing:ask", answer),
        ),
      onSharing: (listener) => subscribe("miko:sharing", listener),
    },
    models: {
      onChanged: (listener) => subscribe("miko:models:changed", listener),
      available: () => invoke("miko:models:available"),
      check: (accountId, deviceId) =>
        readableRequest("miko:models:check", () =>
          deviceId
            ? invoke("miko:models:check", accountId, deviceId)
            : invoke("miko:models:check", accountId),
        ),
      slots: () => readableRequest("miko:models:slots", () => invoke("miko:models:slots")),
      setSlotMembership: (key, slot, on) =>
        readableRequest("miko:models:slots:set", () =>
          invoke("miko:models:slots:set", key, slot, on),
        ),
      setSpeed: (key, speed) =>
        readableRequest("miko:models:speed:set", () => invoke("miko:models:speed:set", key, speed)),
      setReasoning: (key, slot, level) =>
        readableRequest("miko:models:reasoning:set", () =>
          invoke("miko:models:reasoning:set", key, slot, level),
        ),
      setPersistentReasoning: (key, slot) =>
        readableRequest("miko:models:reasoning:persistent:set", () =>
          invoke("miko:models:reasoning:persistent:set", key, slot),
        ),
      resetSlots: (providerId) =>
        readableRequest("miko:models:slots:reset", () =>
          providerId === undefined
            ? invoke("miko:models:slots:reset")
            : invoke("miko:models:slots:reset", providerId),
        ),
      // Decision models hang off the frozen `settings` namespace rather than
      // a new top-level key (S7b): the window.mikocrew key set is pinned.
      decisions: () => invoke("miko:settings:decisions"),
      setDecisions: (decisions) =>
        readableRequest("miko:settings:decisions:set", () =>
          invoke("miko:settings:decisions:set", decisions),
        ),
      setDecisionKey: (id, key) =>
        readableRequest("miko:decisions:key:set", () => invoke("miko:decisions:key:set", id, key)),
      removeDecisionKey: (id) =>
        readableRequest("miko:decisions:key:remove", () => invoke("miko:decisions:key:remove", id)),
      setDecisionUse: (request) =>
        readableRequest("miko:decisions:use:set", () => invoke("miko:decisions:use:set", request)),
      liveVoice: () => invoke("miko:settings:live-voice"),
      setLiveVoice: (sent) =>
        readableRequest("miko:settings:live-voice:set", () =>
          invoke("miko:settings:live-voice:set", sent),
        ),
      setLiveVoiceStyle: (sent) =>
        readableRequest("miko:settings:live-voice:style", () =>
          invoke("miko:settings:live-voice:style", sent),
        ),
      hearLiveVoice: (pick) => invoke("miko:live-voice:sample", pick),
      setLiveVoiceKey: (key) => invoke("miko:live-voice:key:set", key),
      removeLiveVoiceKey: () =>
        readableRequest("miko:live-voice:key:remove", () => invoke("miko:live-voice:key:remove")),
      setLiveVoiceOpenAiKey: (key) => invoke("miko:live-voice:openai-key:set", key),
      removeLiveVoiceOpenAiKey: () =>
        readableRequest("miko:live-voice:openai-key:remove", () =>
          invoke("miko:live-voice:openai-key:remove"),
        ),
    },
    update: {
      status: () => invoke("miko:update:status"),
      check: () => invoke("miko:update:check"),
      setChannel: (channel) =>
        readableRequest("miko:update:channel", () => invoke("miko:update:channel", channel)),
      openReleasePage: () => invoke("miko:update:open-release"),
      install: (options) => invoke("miko:update:install", options),
      later: () => invoke("miko:update:later"),
      passwordFreeOff: () => invoke("miko:update:password-free-off"),
      onAsked: (listener) => subscribe("miko:update:asked", listener),
      unsent: (holds) => invoke("miko:update:unsent", holds),
      home: {
        status: () => invoke("miko:home-update:status"),
        // Bare when not Update now, as every major's home reads it (`READ_ONLY_ASKS`).
        install: (options) =>
          readableRequest("miko:home-update:install", () =>
            options
              ? invoke("miko:home-update:install", options)
              : invoke("miko:home-update:install"),
          ),
        later: () =>
          readableRequest("miko:home-update:later", () => invoke("miko:home-update:later")),
        check: () => invoke("miko:home-update:check"),
        setChannel: (channel) =>
          readableRequest("miko:home-update:channel", () =>
            invoke("miko:home-update:channel", channel),
          ),
      },
    },
    releaseNotes: {
      list: () => invoke("miko:release-notes:list"),
      show: (version) => invoke("miko:release-notes:show", version),
      onChange: (listener) => subscribe("miko:release-notes", listener),
    },
    listings: {
      get: (fresh = false) => invoke("miko:settings:listings:get", fresh),
      find: (ask) => invoke("miko:settings:listings:find", ask),
      mine: () => invoke("miko:settings:listings:mine"),
      copies: (fresh = false) => invoke("miko:settings:listings:copies", fresh),
      link: (request) => invoke("miko:settings:listings:link", request),
      look: (id) => invoke("miko:settings:listings:look", id),
      picture: (ask) => invoke("miko:settings:listings:picture", ask),
      add: (id) => invoke("miko:settings:listings:add", id),
    },
    star: {
      get: () => invoke("miko:star:get"),
    },
    cardLinks: {
      get: () => invoke("miko:card-links:get"),
      card: (cardId) => invoke("miko:card-links:card", cardId),
      preview: (cardId, choices, look) => invoke("miko:card-links:preview", cardId, choices, look),
      post: (cardId, choices, look) => invoke("miko:card-links:post", cardId, choices, look),
      postSwitch: (on) => invoke("miko:card-links:post-switch", on),
      create: (cardId, choices, look) => invoke("miko:card-links:create", cardId, choices, look),
      update: (linkId, choices, look) => invoke("miko:card-links:update", linkId, choices, look),
      end: (linkId) => invoke("miko:card-links:end", linkId),
      showDecision: (linkId, on) => invoke("miko:card-links:show-decision", linkId, on),
      onChange: (listener) => subscribe("miko:card-links", listener),
      inputCounts: () => invoke("miko:card-link-input:counts"),
      input: (cardId) => invoke("miko:card-link-input:card", cardId),
      removeNote: (cardId, noteId) => invoke("miko:card-link-input:remove", cardId, noteId),
      onInput: (listener) => subscribe("miko:card-link-input", listener),
    },
    policy: {
      get: () => invoke("miko:policy:get"),
      onChange: (listener) => subscribe("miko:policy", listener),
      onWorkerChange: (listener) => subscribe("miko:policy:worker", listener),
    },
    localYes: {
      get: () => invoke("miko:local-yes:get"),
      answer: (ask, answer) => invoke("miko:local-yes:answer", ask, answer),
      end: (device) => invoke("miko:local-yes:end", device),
      onChange: (listener) => subscribe("miko:local-yes", listener),
      work: {
        get: () => invoke("miko:local-yes:work-get"),
        answer: (ask, answer) => invoke("miko:local-yes:work-answer", ask, answer),
        end: (device) => invoke("miko:local-yes:work-end", device),
        onChange: (listener) => subscribe("miko:local-yes:work", listener),
      },
    },
    claudePolicy: {
      get: () => invoke("miko:claude-policy:get"),
    },
    presence: {
      get: () => invoke("miko:presence:get"),
      homeLogin: () => invoke("miko:home-login:get"),
      setHomeLogin: (enabled) => invoke("miko:home-login:set", enabled),
      set: (settings) =>
        readableRequest("miko:presence:set", () => invoke("miko:presence:set", settings)),
    },
    retention: {
      purge: () => readableRequest("miko:retention:purge", () => invoke("miko:retention:purge")),
      scope: () => invoke("miko:retention:scope"),
      deleteOutside: (label) =>
        readableRequest("miko:retention:delete-outside", () =>
          label === undefined
            ? invoke("miko:retention:delete-outside")
            : invoke("miko:retention:delete-outside", label),
        ),
      keptFiles: () => invoke("miko:retention:kept-files:get"),
      keptFilesComputers: () => invoke("miko:retention:kept-files:computers"),
      setKeptFiles: (length) =>
        readableRequest("miko:retention:kept-files:set", () =>
          invoke("miko:retention:kept-files:set", length),
        ),
      removeKeptFiles: () =>
        readableRequest("miko:retention:kept-files:remove", () =>
          invoke("miko:retention:kept-files:remove"),
        ),
      setAside: () => invoke("miko:retention:set-aside:get"),
      removeSetAside: (folder) =>
        readableRequest("miko:retention:set-aside:remove", () =>
          invoke("miko:retention:set-aside:remove", folder),
        ),
      openKeptFiles: () =>
        readableRequest("miko:app:open-kept-files", () => invoke("miko:app:open-kept-files")),
    },
    knowledge: {
      enabled: () => invoke("miko:knowledge:enabled"),
    },
    capture: {
      begin: (kinds) => invoke("miko:capture:begin", kinds),
      end: () => invoke("miko:capture:end"),
      onEnded: (listener) => subscribe("miko:capture:ended", listener),
    },
    voice: {
      status: () => invoke("miko:voice:status"),
      ensureModel: () => invoke("miko:voice:ensure-model"),
      micAccess: () => invoke("miko:voice:mic-access"),
      openMicSettings: () => invoke("miko:voice:open-mic-settings"),
      recognizer: () => invoke("miko:voice:recognizer"),
      warmUp: () => invoke("miko:voice:warm-up"),
      windowFailure: (failure) => invoke("miko:voice:window-failure", failure),
      // The window's clips are never backed by shared memory, which IPC cannot carry.
      transcribe: (audio) => invoke("miko:voice:transcribe", audio as Float32Array<ArrayBuffer>),
      onProgress: (listener) => subscribe("miko:voice:progress", listener),
      callShown: () => invoke("miko:call:shown"),
      callStart: (input) => invoke("miko:call:start", input),
      callAudio: (callId, pcm) => invoke("miko:call:audio", callId, pcm),
      callCard: (callId, cardId) => invoke("miko:call:card", callId, cardId),
      callMoved: (callId, moveId, moved) => invoke("miko:call:moved", callId, moveId, moved),
      callEnd: (callId) => invoke("miko:call:end", callId),
      callNow: () => invoke("miko:call:now"),
      onCallNow: (listener) => subscribe("miko:call:now", listener),
      onCall: (listener) => subscribe("miko:call:live", listener),
      sharedCall: () => invoke("miko:call:shared"),
      onSharedCall: (listener) => subscribe("miko:call:shared", listener),
      shareCall: (call) => invoke("miko:call:share", call),
      askCall: (ask) => invoke("miko:call:ask", ask),
      onCallAsked: (listener) => subscribe("miko:call:asked", listener),
    },
    auth: {
      providers: () => invoke("miko:auth:providers"),
      missingClients: (deviceId) =>
        deviceId
          ? invoke("miko:auth:missing-clients", deviceId)
          : invoke("miko:auth:missing-clients"),
      installClient: (client, deviceId) =>
        deviceId
          ? invoke("miko:auth:install-client", client, deviceId)
          : invoke("miko:auth:install-client", client),
      replyPrompt: (promptId, value, signInId) =>
        signInId
          ? invoke("miko:auth:prompt-reply", promptId, value, signInId)
          : invoke("miko:auth:prompt-reply", promptId, value),
      cancel: (signInId) =>
        signInId ? invoke("miko:auth:cancel", signInId) : invoke("miko:auth:cancel"),
      onPrompt: (listener) => subscribe("miko:auth:prompt", listener),
      onNotice: (listener) => subscribe("miko:auth:notice", listener),
    },
    accounts: {
      custom: {
        profiles: (deviceId) =>
          deviceId
            ? invoke("miko:accounts:custom:profiles", deviceId)
            : invoke("miko:accounts:custom:profiles"),
        review: (baseUrl, mode, pem, deviceId) =>
          readableRequest("miko:accounts:custom:review", () =>
            deviceId
              ? invoke("miko:accounts:custom:review", baseUrl, mode, pem ?? null, deviceId)
              : pem !== undefined
                ? invoke("miko:accounts:custom:review", baseUrl, mode, pem)
                : invoke("miko:accounts:custom:review", baseUrl, mode),
          ),
        address: (baseUrl, deviceId) =>
          readableRequest("miko:accounts:custom:address", () =>
            deviceId
              ? invoke("miko:accounts:custom:address", baseUrl, deviceId)
              : invoke("miko:accounts:custom:address", baseUrl),
          ),
        connect: (input, deviceId) =>
          readableRequest("miko:accounts:custom:connect", () =>
            deviceId
              ? invoke("miko:accounts:custom:connect", input, deviceId)
              : invoke("miko:accounts:custom:connect", input),
          ),
        prepare: (input) =>
          readableRequest("miko:accounts:custom:prepare", () =>
            invoke("miko:accounts:custom:prepare", input),
          ),
        check: (draftId, modelId, deviceId) =>
          readableRequest("miko:accounts:custom:check", () =>
            deviceId
              ? invoke("miko:accounts:custom:check", draftId, modelId, deviceId)
              : invoke("miko:accounts:custom:check", draftId, modelId),
          ),
        discover: (draftId, deviceId) =>
          readableRequest("miko:accounts:custom:discover", () =>
            deviceId
              ? invoke("miko:accounts:custom:discover", draftId, deviceId)
              : invoke("miko:accounts:custom:discover", draftId),
          ),
        cancel: (draftId, deviceId) =>
          deviceId
            ? invoke("miko:accounts:custom:cancel", draftId, deviceId)
            : invoke("miko:accounts:custom:cancel", draftId),
        save: (draftId, paused, deviceId) =>
          readableRequest("miko:accounts:custom:save", () =>
            deviceId
              ? invoke("miko:accounts:custom:save", draftId, paused, deviceId)
              : invoke("miko:accounts:custom:save", draftId, paused),
          ),
        recheck: (accountId, deviceId) =>
          readableRequest("miko:accounts:custom:recheck", () =>
            deviceId
              ? invoke("miko:accounts:custom:recheck", accountId, deviceId)
              : invoke("miko:accounts:custom:recheck", accountId),
          ),
        list: () => invoke("miko:accounts:custom:list"),
        file: () => invoke("miko:accounts:custom:file"),
        setFile: (path) => invoke("miko:accounts:custom:file:set", path),
      },
      list: () => readableRequest("miko:accounts:list", () => invoke("miko:accounts:list")),
      add: ((
        providerId: string,
        type: "oauth" | "api_key",
        options?: { enterpriseHost?: string; deviceId?: string },
      ) =>
        readableRequest("miko:accounts:add", () =>
          options
            ? invoke("miko:accounts:add", providerId, type, options)
            : invoke("miko:accounts:add", providerId, type),
        )) as FirstmateApi["accounts"]["add"],
      signIn: ((accountId: string, options?: { another?: true; deviceId?: string }) =>
        readableRequest("miko:accounts:sign-in", () =>
          options
            ? invoke("miko:accounts:sign-in", accountId, options)
            : invoke("miko:accounts:sign-in", accountId),
        )) as FirstmateApi["accounts"]["signIn"],
      tryAgain: (accountId, deviceId) =>
        readableRequest("miko:accounts:try-again", () =>
          deviceId
            ? invoke("miko:accounts:try-again", accountId, deviceId)
            : invoke("miko:accounts:try-again", accountId),
        ),
      remove: (accountId, deviceId) =>
        readableRequest("miko:accounts:remove", () =>
          deviceId
            ? invoke("miko:accounts:remove", accountId, deviceId)
            : invoke("miko:accounts:remove", accountId),
        ),
      rename: (accountId, label, deviceId) =>
        readableRequest("miko:accounts:rename", () =>
          deviceId
            ? invoke("miko:accounts:rename", accountId, label, deviceId)
            : invoke("miko:accounts:rename", accountId, label),
        ),
      setEnabled: (accountId, enabled, deviceId) =>
        readableRequest("miko:accounts:set-enabled", () =>
          deviceId
            ? invoke("miko:accounts:set-enabled", accountId, enabled, deviceId)
            : invoke("miko:accounts:set-enabled", accountId, enabled),
        ),
      pin: (providerId, accountId, deviceId) =>
        readableRequest("miko:accounts:pin", () =>
          deviceId
            ? invoke("miko:accounts:pin", providerId, accountId, deviceId)
            : invoke("miko:accounts:pin", providerId, accountId),
        ),
      keepGoing: (accountId, on, deviceId) =>
        readableRequest("miko:accounts:keep-going", () =>
          deviceId
            ? invoke("miko:accounts:keep-going", accountId, on, deviceId)
            : invoke("miko:accounts:keep-going", accountId, on),
        ),
      setAllowanceReader: (accountId, command, deviceId) =>
        readableRequest("miko:accounts:allowance-reader", () =>
          deviceId
            ? invoke("miko:accounts:allowance-reader", accountId, command, deviceId)
            : invoke("miko:accounts:allowance-reader", accountId, command),
        ),
      setBudget: (accountId, budget) =>
        readableRequest("miko:accounts:budget", () =>
          invoke("miko:accounts:budget", accountId, budget),
        ),
      checkAllowanceReader: (command, deviceId) =>
        readableRequest("miko:accounts:allowance-reader-check", () =>
          deviceId
            ? invoke("miko:accounts:allowance-reader-check", command, deviceId)
            : invoke("miko:accounts:allowance-reader-check", command),
        ),
      setUseOn: (accountId, projects, deviceId) =>
        readableRequest("miko:accounts:use-on", () =>
          deviceId
            ? invoke("miko:accounts:use-on", accountId, projects, deviceId)
            : invoke("miko:accounts:use-on", accountId, projects),
        ),
      setUseSavedResets: (accountId, on, options) =>
        readableRequest("miko:accounts:use-saved-resets", () =>
          options
            ? invoke("miko:accounts:use-saved-resets", accountId, on, options)
            : invoke("miko:accounts:use-saved-resets", accountId, on),
        ),
      redeemSavedReset: (accountId, options) =>
        readableRequest("miko:accounts:use-saved-reset", () =>
          options
            ? invoke("miko:accounts:use-saved-reset", accountId, options)
            : invoke("miko:accounts:use-saved-reset", accountId),
        ),
    },
    forges: {
      projects: (host) =>
        // A view of an older home lists through its older request (`src/main/view/projectsListed.ts`).
        readableRequest("miko:forges:projects-listed", () =>
          invoke("miko:forges:projects-listed", host),
        ),
      list: () => invoke("miko:forges:list"),
      signIn: ((host: string, deviceId?: string) =>
        readableRequest("miko:forges:sign-in", () =>
          deviceId
            ? invoke("miko:forges:sign-in", host, deviceId)
            : invoke("miko:forges:sign-in", host),
        )) as FirstmateApi["forges"]["signIn"],
      signInWithBrowser: ((
        input: InvokeRequest<"miko:forges:sign-in-browser">[0],
        deviceId?: string,
      ) =>
        deviceId
          ? invoke("miko:forges:sign-in-browser", input, deviceId)
          : invoke(
              "miko:forges:sign-in-browser",
              input,
            )) as FirstmateApi["forges"]["signInWithBrowser"],
      signInWithKey: (input, deviceId) =>
        deviceId
          ? invoke("miko:forges:sign-in-key", input, deviceId)
          : invoke("miko:forges:sign-in-key", input),
      signInWithCli: (address, deviceId) =>
        deviceId
          ? invoke("miko:forges:sign-in-cli", address, deviceId)
          : invoke("miko:forges:sign-in-cli", address),
      cancel: (deviceId) => invoke("miko:forges:cancel", ...optionalTail(deviceId)),
      setCommitIdentity: (host, identity, revision, deviceId) =>
        deviceId
          ? invoke("miko:forges:commit-identity", host, identity, revision, deviceId)
          : invoke("miko:forges:commit-identity", host, identity, revision),
      signOut: (host, deviceId) =>
        readableRequest("miko:forges:sign-out", () =>
          deviceId
            ? invoke("miko:forges:sign-out", host, deviceId)
            : invoke("miko:forges:sign-out", host),
        ),
      changes: () => invoke("miko:forges:changes"),
      onChange: (listener) => subscribe("miko:forges", listener),
    },
    secrets: {
      shown: () => invoke("miko:secrets:shown"),
      view: () => invoke("miko:secrets:view"),
      entry: (input) => invoke("miko:secrets:entry", input),
      link: (input) => invoke("miko:secrets:link", input),
      action: (input) => invoke("miko:secrets:action", input),
      rehearse: (input) => invoke("miko:secrets:rehearse", input),
      keep: (input) => invoke("miko:secrets:keep", input),
      bring: (input) => invoke("miko:secrets:bring", input),
      exportHistory: () => invoke("miko:secrets:export"),
      onChange: (listener) => subscribe("miko:secrets:changed", listener),
    },
    integrations: {
      list: () => invoke("miko:integrations:list"),
      addMcp: (server, how) =>
        readableRequest("miko:integrations:add", () =>
          how
            ? invoke("miko:integrations:add", server, how)
            : invoke("miko:integrations:add", server),
        ),
      signInAgain: (id) =>
        readableRequest("miko:integrations:sign-in-again", () =>
          invoke("miko:integrations:sign-in-again", id),
        ),
      openSignInPage: (only) =>
        readableRequest("miko:integrations:sign-in-page", () =>
          only
            ? invoke("miko:integrations:sign-in-page", only)
            : invoke("miko:integrations:sign-in-page"),
        ),
      // A target rides only beside a notice's accept: Google, the one kind that takes it, always has one.
      signIn: (kind, consent, target) =>
        readableRequest("miko:integrations:sign-in", () =>
          target && consent
            ? invoke("miko:integrations:sign-in", kind, consent, target)
            : invoke("miko:integrations:sign-in", kind, consent),
        ),
      answerOtherAccount: (kind, add) =>
        readableRequest("miko:integrations:other-account", () =>
          invoke("miko:integrations:other-account", kind, { add }),
        ),
      cancelSignIn: (only) =>
        readableRequest("miko:integrations:sign-in-cancel", () =>
          only
            ? invoke("miko:integrations:sign-in-cancel", only)
            : invoke("miko:integrations:sign-in-cancel"),
        ),
      signInReturn: (id, address) =>
        readableRequest("miko:integrations:sign-in-return", () =>
          invoke("miko:integrations:sign-in-return", { id, address }),
        ),
      linkInbox: () =>
        readableRequest("miko:integrations:inbox-link", () =>
          invoke("miko:integrations:inbox-link"),
        ),
      configure: (id, patch) =>
        readableRequest("miko:integrations:configure", () =>
          invoke("miko:integrations:configure", id, patch),
        ),
      rule: (id, action, allowed, expected) =>
        readableRequest("miko:integrations:rule", () =>
          expected === undefined
            ? invoke("miko:integrations:rule", id, action, allowed)
            : invoke("miko:integrations:rule", id, action, allowed, expected),
        ),
      rules: (id, choice) => invoke("miko:integrations:rules", id, choice),
      groupRule: (id, effect, allowed, expected) =>
        readableRequest("miko:integrations:group-rule", () =>
          expected === undefined
            ? invoke("miko:integrations:group-rule", id, effect, allowed)
            : invoke("miko:integrations:group-rule", id, effect, allowed, expected),
        ),
      places: () => invoke("miko:integrations:places"),
      forgetPlace: (id, action, scope) =>
        readableRequest("miko:integrations:forget-place", () =>
          invoke("miko:integrations:forget-place", id, action, scope),
        ),
      remove: (id) =>
        readableRequest("miko:integrations:remove", () => invoke("miko:integrations:remove", id)),
      check: (id) =>
        readableRequest("miko:integrations:check", () => invoke("miko:integrations:check", id)),
      secret: (id, slot, value) =>
        readableRequest("miko:integrations:secret", () =>
          invoke("miko:integrations:secret", id, slot, value),
        ),
      discord: (request) =>
        readableRequest("miko:integrations:discord", () =>
          invoke("miko:integrations:discord", request),
        ),
      cloud: (request) =>
        readableRequest("miko:integrations:cloud", () =>
          invoke("miko:integrations:cloud", request),
        ),
      keepClient: (kind, file, target) =>
        target
          ? invoke("miko:integrations:client", kind, file, target)
          : invoke("miko:integrations:client", kind, file),
      forgetClient: (kind) => invoke("miko:integrations:forget-client", kind),
      eboekhouden: {
        connect: (input) =>
          readableRequest("miko:integrations:eboekhouden:connect", () =>
            invoke("miko:integrations:eboekhouden:connect", input),
          ),
      },
      bank: {
        prepare: () => invoke("miko:integrations:bank:prepare"),
        saveApp: (input) => invoke("miko:integrations:bank:app", input),
        aspsps: (country) => invoke("miko:integrations:bank:aspsps", country ?? "NL"),
        linkStart: (input) => invoke("miko:integrations:bank:link-start", input),
        linkFinish: (input) => invoke("miko:integrations:bank:link-finish", input),
        linkCancel: (input) =>
          input === undefined
            ? invoke("miko:integrations:bank:link-cancel")
            : invoke("miko:integrations:bank:link-cancel", input),
      },
      clickup: {
        connect: (input) => invoke("miko:integrations:clickup:connect", input),
      },
      onepassword: {
        connect: (input) => invoke("miko:integrations:onepassword:connect", input),
        desktop: () => invoke("miko:integrations:onepassword:desktop"),
        vaults: () => invoke("miko:integrations:onepassword:vaults"),
        items: (vaultId) => invoke("miko:integrations:onepassword:items", { vaultId }),
        fields: (vaultId, itemId) =>
          invoke("miko:integrations:onepassword:fields", { vaultId, itemId }),
        resolve: (reference) => invoke("miko:integrations:onepassword:resolve", { reference }),
      },
      onChange: (listener) => subscribe("miko:integrations", listener),
    },
    observe: {
      enabled: () => invoke("miko:observe:enabled"),
      sessions: () => invoke("miko:observe:sessions"),
      detail: (sessionId) => invoke("miko:observe:detail", sessionId),
    },
    plugins: {
      mountFrame: (request) => invoke("miko:frames:mount", request),
      unmountFrame: (mountId) => invoke("miko:frames:unmount", mountId),
      mainAlive: () => invoke("miko:frames:alive"),
      focusedFrame: () => invoke("miko:frames:focused"),
      pressForSound: () => electron.pressForSound(),
      read: <N extends ReadName>(name: N, args: ReadArgs<N>, grant?: ReadGrant, held?: string) =>
        invokeRead(name, args, grant, held) as Promise<ReadResult<N>>,
      fetch: (call) => invoke("miko:plugins:fetch", call),
      personal: {
        list: () => invoke("miko:plugins:personal:list"),
        onSnapshot: (listener) => subscribe("miko:plugins:personal", listener),
        reportMounts: (mounts) => invoke("miko:plugins:personal:mounts", mounts),
        retry: (extensionId, options) => invoke("miko:plugins:retry", extensionId, options),
        update: (extensionId) => invoke("miko:plugins:update", extensionId),
        allow: (extensionId) => invoke("miko:plugins:allow", extensionId),
        askFirstmate: (extensionId) => invoke("miko:plugins:ask-firstmate", extensionId),
        pressed: (extensionId) => invoke("miko:plugins:pressed", extensionId),
        offPanels: () => invoke("miko:plugins:off-panels"),
        remove: (extensionId, source) =>
          source
            ? invoke("miko:plugins:remove", extensionId, source)
            : invoke("miko:plugins:remove", extensionId),
        askAgain: (extensionId, integration, action) =>
          invoke("miko:plugins:ask-again", extensionId, integration, action),
      },
      integrations: (extensionId, request, options) =>
        invoke("miko:plugins:integrations", extensionId, request, options),
      changeSetting: (extensionId, action, value) =>
        invoke("miko:plugins:settings:change", extensionId, action, value),
      viewKeptFile: (extensionId, fileId) =>
        invoke("miko:plugins:view-kept-file", extensionId, fileId),
      saveKeptFile: (extensionId, fileId) =>
        invoke("miko:plugins:save-kept-file", extensionId, fileId),
      invoke: (extensionId, action, input, options) =>
        invoke("miko:plugins:invoke", extensionId, action, input, options),
      db: {
        request: (request) => invoke("miko:plugins:db", request),
        onChange: (listener) => subscribe("miko:plugins:db", listener),
      },
    },
  };
}
