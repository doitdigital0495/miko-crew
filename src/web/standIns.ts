import {
  ATTACHMENT_HEAD_BYTES,
  ATTACHMENT_MAX_BYTES,
  CHOSEN_FILES_MAX,
  type ChosenFile,
  classifyHead,
  decodeText,
  REFERENCED_FILE_MAX_BYTES,
  safeDisplayName,
  sniffImageType,
} from "@shared/attachments";
import { taskFileKey } from "@shared/cardFiles";
import { DEFAULT_CARD_OVERLAY } from "@shared/cardOverlay";
import { CARD_MEDIA_PIECE_BYTES } from "@shared/cardPictures";
import { HOME } from "@shared/deviceNames";
import { DEFAULT_DICTATION, type DictationSettings } from "@shared/dictation";
import { type CoreInvokeChannel, invokeContract, isViewInvokeChannel } from "@shared/ipc";
import {
  type KeymapSnapshot,
  keymapSnapshot,
  readSavedKeymap,
  savedKeymapSchema,
} from "@shared/keymap";
import { DEFAULT_KEY_REMINDERS } from "@shared/keyReminders";
import { isSafeCardHref } from "@shared/linkify";
import { MESSAGE_FILES_MAX_BYTES } from "@shared/pictureSets";
import type { KeySystem } from "@shared/platform";
import { privateSitesViewSchema } from "@shared/privateSites";
import { STAR_PAGE_URL } from "@shared/releaseTracking";
import { opensFromCard } from "../core/openExternal";
import { pickFiles } from "./filePicks";
import { openPage } from "./homePages";
import type { PageNotifications } from "./pageNotifications";

/**
 * What a browser answers itself (docs/browser-door.md, "What stays with the
 * app"): the requests the desktop app's own program answers, and the look
 * the window keeps for itself, as a desktop view keeps its own
 * (src/main/view/windowLook.ts). Everything a view asks the first mate goes
 * over the connection; a request only the first mate's own computer
 * answers is refused here in the words a desktop view refuses it in.
 *
 * Each answer is the one that hides what a browser cannot do: no dictation
 * (`voice:recognizer` says none), no card overlay key (`unsupported`), no
 * Dock, Start at login or updates of its own (the view's `ThisMac` and the
 * home's update leading), no folder or file pickers of the desktop's.
 */

export type StandInContext = {
  system: KeySystem;
  /** Says a push to the window, as the desktop's program does. */
  push: (channel: string, payload: unknown) => void;
  /** The window's view of the first mate's computer, as it stands. */
  thisMac: () => unknown;
  appVersion: string;
  /** Takes this browser off the first mate's list and starts the page over. */
  leave: () => void;
  /** Asks the first mate over the connection, as every view request goes. */
  ask: (channel: string, args: unknown[]) => Promise<unknown>;
  /** The browser refused to open this address, so the page shows it to press. */
  blocked: (url: string) => void;
  /** The card a pressed notification asks for, once. */
  takeNotified: () => string | null;
  /** Whether cards notify this browser (docs/browser-door.md, "Notifications"). */
  notifications: Pick<PageNotifications, "state" | "turnOn">;
};

type Answer = (args: unknown[], context: StandInContext) => unknown;

const LOOK_KEY = "infinitary-look";

/** The window's own look, saved in this origin's storage as a desktop view saves it on its Mac. */
function savedLook(): Record<string, unknown> {
  try {
    return (JSON.parse(localStorage.getItem(LOOK_KEY) ?? "{}") as Record<string, unknown>) ?? {};
  } catch {
    return {};
  }
}

function keepLook(name: string, value: unknown): unknown {
  const look = savedLook();
  look[name] = value;
  localStorage.setItem(LOOK_KEY, JSON.stringify(look));
  return value;
}

/** Plain http opens only to a name the captain's Private sites list covers, as the desktop's program opens it. */
async function openListedSite(url: string, context: StandInContext): Promise<unknown> {
  const readSites = async () => {
    const view = await context.ask("miko:browser:private-sites", []);
    return privateSitesViewSchema.parse(view).sites;
  };
  if (!(await opensFromCard(url, readSites))) return { ok: false, refused: true };
  // Safari no longer counts the press once the list has come over the connection.
  openPage(url, context.blocked);
  return ok;
}

/** Saves a picture or file the page made, as the browser's own download. */
function download(name: string, data: Blob): { savedAs: string } {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(data);
  link.download = name;
  link.rel = "noopener";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  return { savedAs: name };
}

function bytesOf(base64: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0));
}

type Piece = { name: string; bytes: number; offset: number; data: string };

/**
 * A card's or a panel's file read a piece at a time through the first mate,
 * as the desktop's Save reads it (src/main/ipc/index.ts), then handed to the
 * browser as its own download, which the browser names and places.
 */
async function savePieces(
  context: StandInContext,
  channel: string,
  first: unknown[],
): Promise<{ savedAs: string; path: string }> {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  let name = "file";
  for (;;) {
    const piece = (await context.ask(channel, [...first, offset])) as Piece;
    name = piece.name;
    const data = bytesOf(piece.data);
    parts.push(data);
    offset += data.length;
    if (data.length === 0 || offset >= piece.bytes) break;
  }
  return { ...download(name, new Blob(parts)), path: "" };
}

const PICTURE_EXTENSION: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
};

type PictureSource = { picture: string } | { demo: string } | { png: string };

/** The picture viewer's Save to Downloads: a kept picture, a recording piece by piece, or the PNG the window drew. */
async function savePicture(
  context: StandInContext,
  name: string,
  source: PictureSource,
): Promise<{ savedAs: string; path: string }> {
  const safe = name.replace(/[\\/:]/g, "-");
  if ("png" in source)
    return {
      ...download(`${safe}.png`, new Blob([bytesOf(source.png)], { type: "image/png" })),
      path: "",
    };
  if ("picture" in source) {
    const read = (await context.ask("miko:cards:picture", [source.picture])) as {
      contentType: string;
      data: string;
    };
    const extension = PICTURE_EXTENSION[read.contentType] ?? "png";
    return {
      ...download(
        `${safe}.${extension}`,
        new Blob([bytesOf(read.data)], { type: read.contentType }),
      ),
      path: "",
    };
  }
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  let contentType = "";
  for (;;) {
    const piece = (await context.ask("miko:cards:media", [
      source.demo,
      offset,
      CARD_MEDIA_PIECE_BYTES,
    ])) as {
      contentType: string;
      size: number;
      data: string;
    };
    contentType = piece.contentType;
    const data = bytesOf(piece.data);
    parts.push(data);
    offset += data.length;
    if (data.length === 0 || offset >= piece.size) break;
  }
  const extension = PICTURE_EXTENSION[contentType] ?? "mp4";
  return { ...download(`${safe}.${extension}`, new Blob(parts, { type: contentType })), path: "" };
}

/**
 * Save all: each file as a download of its own, since a page makes no
 * folder in Downloads; the answer counts the files the browser was handed.
 */
async function saveAll(
  context: StandInContext,
  files: { channel: string; args: unknown[]; id: string }[],
  name: string,
): Promise<{
  savedAs: string;
  path: string;
  saved: number;
  failed: { id: string; why: string }[];
}> {
  const failed: { id: string; why: string }[] = [];
  let saved = 0;
  for (const file of files) {
    try {
      await savePieces(context, file.channel, file.args);
      saved += 1;
    } catch (error) {
      failed.push({ id: file.id, why: error instanceof Error ? error.message : String(error) });
    }
  }
  return { savedAs: name, path: "", saved, failed };
}

/**
 * One file the browser's own picker chose, read under the desktop picker's
 * rules (`importChosenFile`, src/core/attachments.ts) except that a file in
 * a browser has no path, so one past the message's cap cannot go by reference.
 */
async function chosenFile(file: File): Promise<ChosenFile> {
  const name = safeDisplayName(file.name);
  try {
    const head = new Uint8Array(await file.slice(0, ATTACHMENT_HEAD_BYTES).arrayBuffer());
    const kind = classifyHead(head, file.size);
    if (kind.kind === "image" && file.size > ATTACHMENT_MAX_BYTES) return { kind: "too-big", name };
    if (kind.kind !== "image" && file.size > REFERENCED_FILE_MAX_BYTES)
      return { kind: "over-limit", name };
    const maxBytes = kind.kind === "image" ? ATTACHMENT_MAX_BYTES : MESSAGE_FILES_MAX_BYTES;
    if (file.size > maxBytes) return { kind: "too-big", name };
    const data = new Uint8Array(await file.arrayBuffer());
    if (kind.kind === "image") {
      const mimeType = sniffImageType(data);
      return mimeType ? { kind: "image", name, mimeType, data } : { kind: "unreadable", name };
    }
    if (kind.kind === "text" && file.size <= ATTACHMENT_MAX_BYTES && decodeText(data) !== undefined)
      return { kind: "text", name, data };
    return { kind: "file", name, data };
  } catch {
    return { kind: "unreadable", name };
  }
}

/** The browser's file picker in place of the desktop's: null when the person cancels. */
async function chooseFiles(): Promise<ChosenFile[] | null> {
  const files = (await pickFiles(true)).slice(0, CHOSEN_FILES_MAX);
  return files.length === 0 ? null : Promise.all(files.map(chosenFile));
}

const KEYMAP_KEY = "infinitary-keymap";

/** The keys saved in this origin's storage, as a desktop window keeps its keys on its own computer. */
function savedKeys(): ReturnType<typeof readSavedKeymap> {
  const raw = localStorage.getItem(KEYMAP_KEY);
  if (raw === null) return readSavedKeymap(undefined);
  try {
    return readSavedKeymap(JSON.parse(raw));
  } catch {
    return readSavedKeymap(null);
  }
}

let keymap: KeymapSnapshot | null = null;
function keymapNow(system: KeySystem): KeymapSnapshot {
  keymap ??= keymapSnapshot(savedKeys(), 1, [], system);
  return keymap;
}

/** The keys the window installed now, for the bridge's own key matching. */
export function installedKeymap(system: KeySystem): KeymapSnapshot {
  return keymapNow(system);
}

const ok = { ok: true } as const;
const DICTATION_OFF: DictationSettings = { ...DEFAULT_DICTATION, enabled: false };

const NOT_HERE = {
  "miko:update:status": true,
  "miko:update:check": true,
  "miko:update:channel": true,
  "miko:update:later": true,
  "miko:update:password-free-off": true,
} as const;

const ANSWERS: Record<string, Answer> = {
  // The window's own look, kept here (`OWN_LOOK`); unsaved, it is the first mate's.
  "miko:settings:appearance:set": ([appearance]) => keepLook("appearance", appearance),
  "miko:settings:layout:set": ([layout]) => keepLook("layout", layout),

  // Updates are the first mate's computer's: its update row leads (`homeUpdates`).
  ...Object.fromEntries(
    Object.keys(NOT_HERE).map((channel) => [
      channel,
      (_args: unknown[], context: StandInContext) => ({
        currentVersion: context.appVersion,
        channel: "stable",
        latestVersion: null,
        updateAvailable: false,
        releaseUrl: null,
        upgradeCommand: "",
      }),
    ]),
  ),
  "miko:update:open-release": () => ok,

  "miko:app:open-external": ([url], context) => {
    if (typeof url !== "string") return { ok: false, refused: true };
    if (!isSafeCardHref(url)) return openListedSite(url, context);
    openPage(url, context.blocked);
    // The first mate keeps that the project's page was opened, so later notes leave their star ask
    // out (docs/release-notes.md, "The star ask"); one out of reach records nothing.
    if (url === STAR_PAGE_URL) context.ask("miko:star:opened", []).catch(() => {});
    return ok;
  },
  "miko:app:start-here": () => false,
  "miko:app:start-details": () => false,
  "miko:app:restart-command": () => false,
  "miko:app:stop-command": () => false,
  "miko:app:quit": () => ok,

  "miko:keyboard:run": () => ok,
  "miko:keyboard:keymap": (_args, context) => keymapNow(context.system),
  "miko:keyboard:panels": ([panels], context) => {
    const now = keymapNow(context.system);
    keymap = keymapSnapshot(
      { saved: now.saved, unreadable: now.unreadable },
      now.version + 1,
      panels as KeymapSnapshot["panels"],
      context.system,
    );
    return keymap;
  },
  "miko:keyboard:save": ([saved], context) => {
    const keys = savedKeymapSchema.parse(saved);
    localStorage.setItem(KEYMAP_KEY, JSON.stringify(keys));
    const now = keymapNow(context.system);
    keymap = keymapSnapshot(savedKeys(), now.version + 1, now.panels, context.system);
    context.push("miko:keyboard:keymap", keymap);
    return keymap;
  },
  "miko:keyboard:reminders": () => DEFAULT_KEY_REMINDERS,
  "miko:keyboard:reminders:set": () => DEFAULT_KEY_REMINDERS,
  "miko:keyboard:letter-ran": () => ok,
  "miko:keyboard:send": () => ({ sent: false }),
  "miko:keyboard:record": () => ok,

  // The card overlay is the desktop app's: its row says this window has none.
  "miko:overlay:settings": () => ({ ...DEFAULT_CARD_OVERLAY, problem: "unsupported" }),
  "miko:overlay:start": () => ({ cardId: null, lent: null }),
  "miko:overlay:hand-back": () => ok,
  "miko:composer:take-kept": () => null,
  "miko:composer:lent": () => ok,

  // One page is this browser's whole program (docs/live-voice/one-call-in-every-page.md): a call
  // it holds is drawn by no other page, and none asks it to mute, as no panel or mute key is here.
  "miko:call:shared": () => null,
  "miko:call:share": () => ok,
  "miko:call:ask": () => ok,

  "miko:window:control": () => {
    window.focus();
    return { maximized: false };
  },
  "miko:window:browser-menu": () => null,
  "miko:window:copy": () => {
    document.execCommand("copy");
    return ok;
  },
  "miko:window:state": () => ({ maximized: false }),
  // A browser tab stands in no window of the app's, and its browser hides the page itself.
  "miko:window:parked": () => ({ parked: false }),
  "miko:window:presence": () => ({ away: false, watched: false }),
  "miko:window:idle": () => ({ seconds: 0 }),

  "miko:app:choose-folder": () => null,
  "miko:app:choose-file": () => null,
  "miko:app:save-picture": ([name, base64]) => {
    if (typeof name !== "string" || typeof base64 !== "string") return null;
    const bytes = Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0));
    return download(
      name.endsWith(".png") ? name : `${name}.png`,
      new Blob([bytes], { type: "image/png" }),
    );
  },
  "miko:files:inspect": () => ({ kind: "no-path" }),
  "miko:files:choose": () => chooseFiles(),
  "miko:cards:save-file": ([cardId, fileId], context) =>
    savePieces(context, "miko:cards:file", [cardId, fileId]),
  "miko:cards:save-picture": ([name, source], context) =>
    savePicture(context, String(name), source as PictureSource),
  "miko:cards:save-files": ([cardId, fileIds, name], context) =>
    saveAll(
      context,
      (fileIds as string[]).map((fileId) => ({
        channel: "miko:cards:file",
        args: [cardId, fileId],
        id: fileId,
      })),
      String(name),
    ),
  "miko:cards:save-task-files": ([, refs, name], context) =>
    saveAll(
      context,
      (refs as { cardId: string; fileId: string }[]).map((ref) => ({
        channel: "miko:cards:file",
        args: [ref.cardId, ref.fileId],
        id: taskFileKey(ref),
      })),
      String(name),
    ),
  "miko:plugins:save-kept-file": ([panelId, fileId], context) =>
    savePieces(context, "miko:plugins:kept-file", [panelId, fileId]),

  // Dictation stays with the app: no recognizer here, so the microphone never shows. Its choice
  // and model belong to the window's own computer (docs/view.md, "Settings on a view"), and the
  // first mate refuses them to every device, so a browser answers them itself: off.
  "miko:settings:dictation:get": () => DICTATION_OFF,
  "miko:settings:dictation:set": () => DICTATION_OFF,
  "miko:voice:status": () => ({ modelReady: false, firstUse: false }),
  "miko:voice:primed": () => ok,
  "miko:voice:mic-access": () => ({ access: "unknown" }),
  "miko:voice:open-mic-settings": () => ok,
  "miko:voice:recognizer": () => ({ where: "none" }),

  "miko:cards:take-notified": (_args, context) => ({ cardId: context.takeNotified() }),
  "miko:cards:saved-files": () => ({ files: [], batch: null }),
  "miko:cards:saved-task-files": () => ({ files: [], batch: null }),
  "miko:cards:open-saved-file": () => "missing",
  "miko:cards:open-task-folder": () => "missing",
  "miko:cards:view-file": () => ({ refused: "not-viewable" }),
  "miko:cards:view-close": () => ok,
  "miko:plugins:view-kept-file": () => ({ refused: "not-viewable" }),

  // The app-frame: scheme is the desktop program's; in a browser the door serves the frame
  // hosts under /frame/<key>/ (docs/browser-door.md, "Frames"), and the first mate mounts them.
  "miko:frames:mount": (args, context) => context.ask("miko:browsers:frame-mount", args),
  "miko:frames:unmount": (args, context) => context.ask("miko:browsers:frame-unmount", args),
  "miko:frames:alive": () => ok,
  "miko:frames:focused": () => null,

  "miko:browsers:notifications-here": (_args, context) => context.notifications.state(),
  "miko:browsers:notify-here": (_args, context) => context.notifications.turnOn(),

  "miko:devices:this-mac": (_args, context) => context.thisMac(),
  "miko:devices:show-first-mate": () => ({ shown: false, refused: "not-kept" }),
  "miko:devices:open-sharing": () => ok,
  "miko:devices:control-from-here": () => ({ followed: false }),
  "miko:devices:follow-added": () => ({
    followed: false,
    follows: false,
    joins: false,
    pastes: false,
    outside: false,
  }),
  "miko:devices:leave": (_args, context) => {
    context.leave();
    return ok;
  },
  "miko:devices:set-up-work": () => ok,
  "miko:local-yes:work-get": () => ({ state: null, failed: false }),
  "miko:local-yes:work-answer": () => ({ state: null, failed: false }),
  "miko:local-yes:work-end": () => ({ state: null, failed: false }),
  "miko:update:unsent": () => ok,
  "miko:observe:enabled": () => ({ enabled: false }),
};

/**
 * The desktop program's requests this page answers no stand-in for, each
 * with where the browser window leaves it: answered by the bridge itself,
 * or reached by no control the window draws in a browser. A request named
 * here throws in `answerHere`, as a desktop view refuses one its own
 * program does not answer.
 */
export const HOST_NOT_ANSWERED_HERE: Readonly<Record<string, string>> = {
  "miko:keyboard:offer": "The bridge matches the key itself against the installed keymap.",
  "miko:composer:keep":
    "Only words a card overlay hands back are kept, and a browser has no overlay: miko:composer:take-kept answers null there.",
  "miko:window:fence": "The bridge answers it once every push before it was handed on.",
  "miko:window:solid":
    "Only a page marked see-through asks it, and a browser's page is never marked so.",
  "miko:devices:first-mates":
    "Refused, so the window keeps no first mates list: no switcher, Your first mates or Add another first mate.",
  "miko:devices:join":
    "Only Add another first mate and the first-run gate's own choices join, which a browser never draws.",
  "miko:devices:join-at":
    "Only Add another first mate and the first-run gate's own choices join, which a browser never draws.",
  "miko:devices:join-held":
    "Only Add another first mate and the first-run gate's own choices join, which a browser never draws.",
  "miko:devices:set-up-here":
    "Only Add another first mate and the first-run gate's own choices ask it, which a browser never draws.",
  "miko:devices:take-over":
    "Take over shows only on a first mates row or a takeOver offer, and a browser has neither.",
  "miko:devices:reach-at":
    "Reach another address shows only where this computer reachesAnother, which a browser never says.",
  "miko:devices:local-tailscale:get":
    "Refused, so built-in Tailscale's row for this computer draws nothing in a browser.",
  "miko:devices:local-tailscale:set":
    "Only built-in Tailscale's row for this computer asks it, which a browser never draws.",
  "miko:devices:local-tailscale:logout":
    "Only built-in Tailscale's row for this computer asks it, which a browser never draws.",
  "miko:devices:browser-files":
    "The first mate asks it over the connection, and the bridge answers it with this browser's own picker.",
  "miko:devices:screen-sharing":
    "Open Screen Sharing shows only in the app's own window, never where thisDesktop says inBrowser.",
  "miko:devices:confirm-move": "The window's page never asks it; the desktop program does.",
  "miko:devices:secret-recovery":
    "The first mate asks it only of an approving computer's program, and a browser is on no devices list.",
  "miko:devices:reach": "The window's page never asks it; the desktop program does.",
  "miko:cards:view-piece":
    "Only the file viewer asks it, and miko:cards:view-file answers not-viewable here, so it never opens.",
  "miko:secrets:export":
    "The first mate refuses Secrets to a browser as to a phone, so its history and export never show.",
  "miko:admin-step:read":
    "An administrator step shows only where this computer says adminSteps, which a browser never says.",
  "miko:admin-step:run":
    "An administrator step shows only where this computer says adminSteps, which a browser never says.",
  "miko:app:open-runbook-folder":
    "Runbooks on a view open their folder in the window instead of asking.",
  "miko:app:open-kept-files": "Kept files on a view draws no Open button.",
  "miko:app:reset":
    "Reset shows on a view only where the first mate's computer says homeResets, which a browser never says.",
  "miko:overlay:settings:set":
    "The card overlay's row draws nothing while its settings answer unsupported, as they do here.",
  "miko:overlay:ready":
    "Only the card overlay's own window asks it, and the door never serves that page.",
  "miko:overlay:hide":
    "Only the card overlay's own window asks it, and the door never serves that page.",
  "miko:overlay:wide":
    "Only the card overlay's own window asks it, and the door never serves that page.",
  "miko:overlay:pointer":
    "Only the card overlay's own window asks it, and the door never serves that page.",
  "miko:overlay:shape":
    "Only the card overlay's own window asks it, and the door never serves that page.",
  "miko:voice:warm-up": "Dictation's recognizer answers none here, so the microphone never shows.",
  "miko:voice:transcribe":
    "Dictation's recognizer answers none here, so the microphone never shows.",
  "miko:voice:window-failure":
    "Dictation's recognizer answers none here, so no recognizer of the window's own runs.",
  "miko:capture:begin": "A browser offers no card its camera or microphone, so no capture asks it.",
  "miko:capture:end": "A browser offers no card its camera or microphone, so no capture asks it.",
};

const LOOK_READS = new Set(["miko:settings:appearance:get", "miko:settings:layout:get"]);

/** Whether this page has its own answer for a request, rather than asking the first mate. */
export function answersHere(channel: string): boolean {
  return channel in ANSWERS || LOOK_READS.has(channel);
}

/**
 * A request's answer in this browser, or `undefined` when the first mate
 * answers it over the connection. Throws for one neither answers.
 */
export function answerHere(
  channel: string,
  args: unknown[],
  context: StandInContext,
): { value: unknown } | undefined {
  const answer = ANSWERS[channel];
  if (answer) return { value: answer(args, context) };
  if (LOOK_READS.has(channel)) {
    const look = savedLook()[channel === "miko:settings:appearance:get" ? "appearance" : "layout"];
    return look === undefined ? undefined : { value: look };
  }
  const contract = invokeContract[channel as CoreInvokeChannel] as { surface?: string } | undefined;
  if (contract && contract.surface !== "host" && isViewInvokeChannel(channel as CoreInvokeChannel))
    return undefined;
  throw new Error(`${channel} is answered only on ${HOME.the}.`);
}
