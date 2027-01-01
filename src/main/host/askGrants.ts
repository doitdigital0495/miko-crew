import type { HostAskKind } from "@core/host";

/**
 * What one browser's pages were let use, each permission by the site it was
 * granted to (docs/task-browser.md, "A site's asks"). `apply` makes each
 * grant and its revoke take effect in the engine; the built-in engine's
 * permission handlers read `has` instead.
 */
export class AskGrants {
  private readonly held = new Set<string>();
  /** Whether the captain holds the browser, so a site his input reaches may write the clipboard. */
  private writing = false;
  /** Counts revokes, so a grant still being made when one runs is taken back too. */
  private revokes = 0;
  /** What each camera or microphone call the page's guard let run, and that has not ended, may still open. */
  private readonly calls = new Set<{ origin: string; permissions: readonly AskPermission[] }>();
  /** How many camera and microphone calls were let run, and which was each site's last. */
  readonly captured = { calls: 0, last: new Map<string, number>() };
  /** A page of the browser opened a window (`endUnfollowed`, ./taskBrowser.ts). */
  openedWindow = false;

  constructor(
    private readonly apply: (
      permission: AskPermission,
      origin: string,
      granted: boolean,
    ) => Promise<void> = async () => undefined,
  ) {}

  /** Whether a site already holds every permission the ask would grant. */
  granted(kind: HostAskKind, origin: string): boolean {
    const wanted = ASK_PERMISSIONS[kind];
    return wanted.length > 0 && wanted.every((permission) => this.has(permission, origin));
  }

  has(permission: AskPermission, origin: string): boolean {
    return this.held.has(`${origin} ${permission}`);
  }

  async grant(kind: HostAskKind, origin: string): Promise<void> {
    for (const permission of ASK_PERMISSIONS[kind]) {
      await this.apply(permission, origin, true);
      this.held.add(`${origin} ${permission}`);
    }
  }

  /** A guard's camera or microphone call is let run; the answer ends it. */
  letCapture(kind: HostAskKind, origin: string): () => void {
    const call = { origin, permissions: ASK_PERMISSIONS[kind] };
    this.calls.add(call);
    this.captured.calls += 1;
    this.captured.last.set(origin, this.captured.calls);
    return () => this.calls.delete(call);
  }

  /**
   * Whether the engine may open these devices for a site: once for each call
   * the page's guard let run, since only the guard ends what a call opened
   * at Return control (`pickerGuard`).
   */
  takeCapture(origin: string, permissions: readonly AskPermission[]): boolean {
    const fits = [...this.calls].filter(
      (call) =>
        call.origin === origin &&
        permissions.every((permission) => call.permissions.includes(permission)),
    );
    // Two frames of a site may ask at once: the call that asked for just these goes first.
    const call = fits.find((each) => each.permissions.length === permissions.length) ?? fits[0];
    return call !== undefined && this.calls.delete(call);
  }

  /** The captain holds the browser: `allowWrites` grants a site the clipboard until the revoke. */
  holdWrites(): void {
    this.writing = true;
  }

  /**
   * The captain's input is about to reach a site: while he holds the
   * browser, it may write the clipboard, as a person's click on a site's
   * copy button lets it. A revoke that runs meanwhile takes it back.
   */
  async allowWrites(origin: string): Promise<void> {
    if (!this.writing || !origin || this.has("clipboard-write", origin)) return;
    const revokes = this.revokes;
    await this.apply("clipboard-write", origin, true);
    if (revokes !== this.revokes || !this.writing) {
      await this.apply("clipboard-write", origin, false).catch(() => undefined);
      return;
    }
    this.held.add(`${origin} clipboard-write`);
  }

  async revoke(): Promise<void> {
    this.writing = false;
    this.revokes += 1;
    const held = [...this.held];
    this.held.clear();
    this.calls.clear();
    for (const each of held) {
      const at = each.lastIndexOf(" ");
      await this.apply(each.slice(at + 1) as AskPermission, each.slice(0, at), false).catch(
        () => undefined,
      );
    }
  }
}

/** The engine's own permissions a yes to each ask grants: none for a passkey, which the page's call itself asks. */
export const ASK_PERMISSIONS: Record<HostAskKind, readonly AskPermission[]> = {
  passkey: [],
  platform: [],
  camera: ["camera"],
  microphone: ["microphone"],
  "camera-microphone": ["camera", "microphone"],
  notifications: ["notifications"],
  clipboard: ["clipboard-read"],
};

/** A permission an ask, or the captain's hold (`AskGrants.allowWrites`), may grant, by its name in the browser's own protocol. */
export type AskPermission =
  | "camera"
  | "microphone"
  | "notifications"
  | "clipboard-read"
  | "clipboard-write";
