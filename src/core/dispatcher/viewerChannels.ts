import type { CoreInvokeChannel } from "@shared/ipc";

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
