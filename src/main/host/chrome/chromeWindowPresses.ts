import type { InstalledBrowser } from "@core/host";
import type { CdpPipe } from "./cdpPipe";

// What a press or a pointer does to Chrome's minimized window (docs/task-browser.md, "Installed browser engines").
/**
 * Whether a mouse press in a page can bring Chrome's minimized window out:
 * Chrome on Linux asks the window manager to make its window active at a
 * press in a page that lacks the keyboard, as every page of a minimized
 * window does, and a window manager that honors the ask brings the window
 * out and gives it the keyboard (docs/task-browser.md, "Installed browser
 * engines"). Chrome on macOS and Windows asks nothing at a press.
 */
export function pressRaisesWindow(platform: NodeJS.Platform): boolean {
  return platform === "linux";
}

/**
 * Whether a click, hover, drag or wheel holds the page's picture stream:
 * Chrome on Windows never draws a minimized window, and Google Chrome on
 * Linux holds a minimized window's page back too, so its page soon gets
 * about one frame a second, which each of them waits for (docs/task-browser.md,
 * "Installed browser engines"). A Google Chrome on Linux that keeps drawing
 * the page only starts and stops a stream it did not need. Edge on Linux was
 * never measured, so it keeps its own path.
 */
export function pointerHoldsStream(platform: NodeJS.Platform, browser: InstalledBrowser): boolean {
  return platform === "win32" || (platform === "linux" && browser === "chrome");
}

/**
 * After a press in the page, the host asks Chrome to minimize the page's
 * window again (`pressRaisesWindow`), unless the host had brought it out
 * itself. Chrome asks to come forward before it answers the press, and
 * asks to be minimized on the same connection to the display server
 * after, so a window manager that takes a client's requests in order
 * minimizes the window again; it still comes forward first.
 *
 * Only the command goes: the host's record of the windows it keeps
 * minimized stays as it is, so a window `showWindow` brings out while the
 * command waits for its answer is never marked minimized again, and the
 * next press leaves it out.
 */
export async function redock(
  state: { pipe: CdpPipe; docked: ReadonlySet<number> },
  targetId: string,
): Promise<void> {
  const windowId = await state.pipe
    .send<{ windowId: number }>("Browser.getWindowForTarget", { targetId })
    .then(
      (answer) => answer.windowId,
      () => undefined,
    );
  if (windowId === undefined || !state.docked.has(windowId)) return;
  await state.pipe
    .send("Browser.setWindowBounds", { windowId, bounds: { windowState: "minimized" } })
    .catch(() => undefined);
}
