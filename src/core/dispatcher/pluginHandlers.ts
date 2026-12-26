import type { CoreInvokeChannel, InvokeRequest, InvokeResponse } from "@shared/ipc";
import { askedFromAView, askingViewActor } from "../askedFromAView";
import type { CoreServices } from "../coreServices";
import type { HostCapabilities } from "../host";
import {
  appPanelChangeGrant,
  appPanelGatesOf,
  appPanelsFor,
  appPanelVersion,
} from "../personal/appPanelsServed";
import { panelChange, windowOfDevice } from "../personal/panelChange";
import { readPanelGraph } from "../personal/panelGraph";
import {
  type PanelLibraryFile,
  readAppPanelFiles,
  readPanelLibrary,
} from "../personal/panelLibrary";

type PluginHandlers = {
  [C in Extract<
    CoreInvokeChannel,
    | "miko:plugins:personal:list"
    | "miko:plugins:kept-file"
    | "miko:plugins:files"
    | "miko:plugins:library"
    | "miko:plugins:app-panels"
    | "miko:plugins:app-panel-files"
    | "miko:plugins:personal:mounts"
    | "miko:plugins:invoke"
    | "miko:plugins:db"
    | "miko:plugins:retry"
    | "miko:plugins:update"
    | "miko:plugins:allow"
    | "miko:plugins:ask-firstmate"
    | "miko:plugins:pressed"
    | "miko:plugins:off-panels"
    | "miko:plugins:remove"
    | "miko:plugins:integrations"
    | "miko:plugins:ask-again"
    | "miko:plugins:settings:change"
  >]: (...args: InvokeRequest<C>) => Promise<InvokeResponse<C>> | InvokeResponse<C>;
};

/**
 * The panel channels: a window or a phone reads a panel's files and runs its
 * calls. `outer` reads the dispatcher's own entry, built after these
 * handlers, so a panel's change of a setting runs as the captain's write.
 */
export function pluginHandlers(
  services: CoreServices,
  host: HostCapabilities,
  outer: () => Parameters<typeof panelChange>[0],
): PluginHandlers {
  /** The panel library as this run read it, which its build fixed (`miko:plugins:library`). */
  let panelLibrary: Promise<PanelLibraryFile[]> | undefined;
  return {
    // Personal extensions (talk-to-personalize Step 2).
    // A panel being built shows only in a window on this computer
    // (docs/view.md, "Panels in every window").
    "miko:plugins:personal:list": () => {
      const snapshot = services.personal.snapshot();
      return askedFromAView() ? { extensions: snapshot.extensions } : snapshot;
    },
    "miko:plugins:kept-file": (panelId, fileId, offset) =>
      services.personal.keptFilePiece(panelId, fileId, offset),
    "miko:plugins:files": async (request) => {
      if (request.draft && askedFromAView()) return null;
      const dir = services.personal.framePanelDir(
        request.source,
        request.id,
        request.version,
        request.draft ? { draft: true } : {},
      );
      if (!dir) return null;
      const files = await readPanelGraph(dir);
      return {
        builtFor: host.app.version,
        files: [...files].map(([path, bytes]) => ({
          path,
          data: Buffer.from(bytes).toString("base64"),
        })),
      };
    },
    // The library a panel's files import, for a phone or a window on another
    // version (docs/view.md): only at this computer's version, read once a run.
    "miko:plugins:library": async ({ version }) => {
      const lib = host.frameLib;
      if (!lib || version !== host.app.version) return null;
      panelLibrary ??= readPanelLibrary(lib).catch((error: unknown) => {
        panelLibrary = undefined;
        throw error;
      });
      return { version, files: await panelLibrary };
    },
    // The app's own panels a phone may draw (docs/view.md, "The app's own
    // panels on the phone"), and one of them's files at the version listed.
    "miko:plugins:app-panels": () =>
      appPanelsFor(appPanelGatesOf(services), host.frameLib?.pins, host.app.version),
    "miko:plugins:app-panel-files": async ({ id, version }) => {
      const lib = host.frameLib;
      if (!lib) return null;
      const shown = appPanelsFor(appPanelGatesOf(services), lib.pins, host.app.version);
      if (appPanelVersion(shown, id) !== version) return null;
      return { builtFor: host.app.version, files: await readAppPanelFiles(lib, id) };
    },
    // The placement a crewmate waits on is this computer's window's: a
    // window on another computer places its panels its own way.
    "miko:plugins:personal:mounts": (mounts) => {
      if (!askedFromAView()) services.panelMounts.note(mounts);
      return { ok: true };
    },
    "miko:plugins:invoke": (extensionId, action, input, options) =>
      services.personal.invoke(extensionId, action, input, options),
    "miko:plugins:db": (request) => services.personal.storeRequest(request),
    "miko:plugins:retry": (extensionId, options) => services.personal.retry(extensionId, options),
    "miko:plugins:update": (extensionId) => services.personal.askUpdate(extensionId),
    // A project panel's Allow puts its add card up: the panel's own, or its runbook's.
    "miko:plugins:allow": (extensionId) => {
      const panel = services.projectPanels.itemOf(extensionId);
      if (panel) return services.projectPanels.allow(panel);
      const runbook = services.projectRunbooks.itemOf(extensionId);
      return runbook ? services.projectRunbooks.allow(runbook) : false;
    },
    "miko:plugins:ask-firstmate": (extensionId) => services.personal.askFirstmate(extensionId),
    "miko:plugins:pressed": (extensionId) => services.personal.notePressed(extensionId),
    "miko:plugins:off-panels": () => services.personal.offPanels(),
    "miko:plugins:remove": (extensionId, source) => services.removePanel(extensionId, source),
    "miko:plugins:integrations": (extensionId, request, options) =>
      services.personal.integrationsRequest(extensionId, request, options),
    "miko:plugins:ask-again": (extensionId, integration, action) =>
      services.personal.askAgain(extensionId, integration, action),
    // A panel's change of a setting it was granted, run as the captain
    // (`personal/panelChange.ts`), from whichever window or phone asked it.
    "miko:plugins:settings:change": (extensionId, action, value) =>
      panelChange(
        outer(),
        (id, name) =>
          appPanelChangeGrant(appPanelGatesOf(services), id, name) ??
          services.personal.changeGrant(id, name),
        extensionId,
        action,
        value,
        askingViewActor(),
        windowOfDevice(outer()),
      ),
  };
}
