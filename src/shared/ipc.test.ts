import { describe, expect, it } from "vitest";
import { CONVERSE_TEXT_MAX_CHARS } from "./cards";
import {
  CHANGE_PRESENTATIONS_SINCE,
  contractAccess,
  hasSince16,
  homeHearsWhileReading,
  MESSAGES_WHILE_READING,
  PLACED_WORK_SINCE,
  sideToUpdate,
  speaksChangePresentations,
  takesWork,
} from "./contractFeatures";
import {
  CORE_INVOKE_CHANNELS,
  CORE_PUSH_CHANNELS,
  HOME_CAPABILITIES,
  HOST_INVOKE_CHANNELS,
  INVOKE_CHANNELS,
  invokeContract,
  isViewInvokeChannel,
  PROTOCOL_VERSION,
  PUSH_CHANNELS,
  parseInvokeRequest,
  pushContract,
  VIEW_FLOOR,
  VIEW_INVOKE_CHANNELS,
  WORK_INVOKE_CHANNELS,
} from "./ipc";

// INF-7970: Settings Secrets and signed copy use the paired transport; rehearsal stays home.
const pairedSecretsChannels = [
  "miko:secrets:action",
  "miko:secrets:approvals",
  "miko:secrets:bring",
  "miko:secrets:decide",
  "miko:secrets:enroll",
  // Only the controlling computer's program can spend its setup confirmation.
  "miko:secrets:enroll-confirm",
  "miko:secrets:entry",
  "miko:secrets:history",
  "miko:secrets:keep",
  "miko:secrets:link",
  "miko:secrets:paired-copy",
  "miko:secrets:shown",
  "miko:secrets:view",
];

describe("ipc contract", () => {
  // INF-2022: adding exact-update acknowledgements must not change the existing two-argument request.
  it("keeps legacy sighting arguments unchanged while adding a separate exact-update request", () => {
    expect(parseInvokeRequest("miko:cards:seen", ["card-findings", "offer-findings"])).toEqual([
      "card-findings",
      "offer-findings",
    ]);
    expect(() =>
      parseInvokeRequest("miko:cards:seen", ["card-findings", "offer-findings", "update-findings"]),
    ).toThrow();
    expect(
      parseInvokeRequest("miko:cards:seen-update", [
        "card-findings",
        "lifecycle-findings",
        "released-answer",
      ]),
    ).toEqual(["card-findings", "lifecycle-findings", "released-answer"]);
  });

  it("accepts a well-formed healthcheck response", () => {
    const parsed = invokeContract["miko:app:healthcheck"].response.parse({
      ok: true,
      version: "0.0.0",
      platform: "darwin",
      protocolVersion: PROTOCOL_VERSION,
      capabilities: [...HOME_CAPABILITIES],
    });
    expect(parsed.version).toBe("0.0.0");
    expect(parsed.protocolVersion).toBe(PROTOCOL_VERSION);
    expect(parsed.capabilities).toEqual(["connection"]);
  });

  it("reads a capability it does not know yet, so a newer home's list still parses", () => {
    const parsed = invokeContract["miko:app:healthcheck"].response.parse({
      ok: true,
      version: "0.0.0",
      platform: "darwin",
      protocolVersion: PROTOCOL_VERSION,
      capabilities: ["connection", "a-capability-from-later"],
    });
    expect(parsed.capabilities).toContain("a-capability-from-later");
  });

  it("makes the handshake carry a protocol version a client can compare", () => {
    expect(PROTOCOL_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    // A response without it is not a healthcheck: a client that reads the
    // field must never see undefined instead of a version.
    const missing = invokeContract["miko:app:healthcheck"].response.safeParse({
      ok: true,
      version: "0.0.0",
      platform: "darwin",
    });
    expect(missing.success).toBe(false);
  });

  it("bounds a captain turn by the limits the composer reads", () => {
    const at = "x".repeat(CONVERSE_TEXT_MAX_CHARS);
    const image = { mimeType: "image/png" as const, data: "iVBORw0KGgo=" };
    expect(parseInvokeRequest("miko:converse", [at])).toEqual([at]);
    expect(() => parseInvokeRequest("miko:converse", [`${at}x`])).toThrow();
    expect(() => parseInvokeRequest("miko:converse", [{ text: `${at}x` }])).toThrow();
    // A message takes a whole set, up to 25 MB of pictures together (docs/composer.md, "Paste and limits").
    const nine = Array.from({ length: 9 }, () => image);
    expect(parseInvokeRequest("miko:converse", [{ images: nine }])).toEqual([{ images: nine }]);
    const large = { mimeType: "image/png" as const, data: "A".repeat(6 * 1024 * 1024) };
    const fits = Array.from({ length: 5 }, () => large);
    expect(parseInvokeRequest("miko:converse", [{ images: fits }])).toEqual([{ images: fits }]);
    expect(() => parseInvokeRequest("miko:converse", [{ images: [...fits, large] }])).toThrow();
  });

  // The main message lent to the card overlay and handed back (docs/card-overlay.md, "The message
  // box") holds what the main box holds: a whole set, within the same 25 MB.
  it("lends a whole set of pictures to the card overlay and takes it back, within the budget", () => {
    const large = Buffer.alloc(4.5 * 1024 * 1024).toString("base64");
    const picture = (i: number, data: string) => ({
      id: `picture-${i}`,
      mimeType: "image/png" as const,
      data,
      name: `screen-${i + 1}.png`,
      preview: `data:image/png;base64,${data.slice(0, 16)}`,
    });
    const draftOf = (attachments: ReturnType<typeof picture>[]) => ({
      ask: 1,
      draft: {
        text: "Match all of these",
        pastes: [],
        attachments,
        lastSent: null,
        replacing: null,
      },
    });
    const nine = draftOf(Array.from({ length: 9 }, (_, i) => picture(i, "iVBORw0KGgo=")));
    // Five of 4.5 MB fit; a sixth takes them to 27 MB.
    const five = draftOf(Array.from({ length: 5 }, (_, i) => picture(i, large)));
    const six = draftOf(Array.from({ length: 6 }, (_, i) => picture(i, large)));
    for (const channel of ["miko:composer:lent", "miko:overlay:hand-back"] as const) {
      const request = invokeContract[channel].request;
      expect(request.parse([nine])).toEqual([nine]);
      expect(request.parse([five])).toEqual([five]);
      expect(request.safeParse([six]).success).toBe(false);
    }
  });

  it("allows four file pastes in turns and replies but refuses a fifth or oversized UTF-8 text", () => {
    const files = Array.from({ length: 4 }, () => ({ text: "x".repeat(78438) }));
    for (const [channel, args] of [
      ["miko:converse", [{ text: "look", files }]],
      ["miko:cards:reply", ["card-1", { text: "look", files }]],
    ] as const) {
      expect(parseInvokeRequest(channel, args)).toEqual(args);
      const prefix = channel === "miko:cards:reply" ? ["card-1"] : [];
      expect(() =>
        parseInvokeRequest(channel, [...prefix, { files: [...files, files[0]] }]),
      ).toThrow();
      expect(() =>
        parseInvokeRequest(channel, [
          ...prefix,
          { files: [{ text: "é".repeat(3 * 1024 * 1024) }] },
        ]),
      ).toThrow();
    }
  });

  it("parses a request once, for whichever transport carries it", () => {
    expect(parseInvokeRequest("miko:cards:act", ["card-1", "land", "chrome"])).toEqual([
      "card-1",
      "land",
      "chrome",
    ]);
    expect(() => parseInvokeRequest("miko:cards:act", ["card-1", "land"])).toThrow(
      "Rejected miko:cards:act: malformed request",
    );
  });

  it("names the field and its limit when an MCP server's name or Runs is too long", () => {
    // INF-7147: Settings showed "malformed request" for a name over 64
    // characters, and the first mate's addition read the same words.
    const runs = "https://mcp.example.com/mcp";
    expect(() =>
      parseInvokeRequest("miko:integrations:add", [
        { name: "n".repeat(65), runs },
        { signIn: true },
      ]),
    ).toThrow("Rejected miko:integrations:add: name is longer than 64 characters");
    expect(() =>
      parseInvokeRequest("miko:integrations:add", [{ name: "Docs", runs: "r".repeat(2049) }]),
    ).toThrow("Rejected miko:integrations:add: runs is longer than 2048 characters");
    expect(
      parseInvokeRequest("miko:integrations:add", [
        { name: "n".repeat(64), runs: "r".repeat(2048) },
      ]),
    ).toEqual([{ name: "n".repeat(64), runs: "r".repeat(2048) }]);
  });

  it("carries a click's submission beside act, close and reply as it comes", () => {
    // The core reads it leniently and only records it, so the wire never
    // refuses a choice over metadata (docs/card-evidence.md).
    const submission = { id: "gesture-0001", offerId: "offer-1" };
    const act = ["card-1", "go", "chrome", undefined, submission];
    expect(parseInvokeRequest("miko:cards:act", act)).toEqual(act);
    expect(parseInvokeRequest("miko:cards:close", ["card-1", { unreadable: true }])).toEqual([
      "card-1",
      { unreadable: true },
    ]);
    expect(parseInvokeRequest("miko:cards:reply", ["card-1", "Why?", submission])).toEqual([
      "card-1",
      "Why?",
      submission,
    ]);
  });

  it("preserves optional card action values, including falsy values", () => {
    for (const value of [{ planes: [{ speed: 0.5, tiltDeg: 42 }] }, null, false, 0, ""]) {
      const args = ["card-1", "use-settings", "frame", value];
      expect(parseInvokeRequest("miko:cards:act", args)).toEqual(args);
    }
  });

  it("carries the plugin host's reads and the mediated fetch seam on the core surface", () => {
    expect(invokeContract["miko:observe:live"].surface).toBe("core");
    expect(invokeContract["miko:plugins:fetch"].surface).toBe("core");
    expect(
      invokeContract["miko:plugins:fetch"].response.parse({
        ok: false,
        error: { code: "capability_not_granted", message: "none" },
      }),
    ).toMatchObject({ ok: false });
    expect(
      invokeContract["miko:plugins:fetch"].request.safeParse([
        {
          pluginId: "jira",
          alias: "jira",
          request: { path: "/x", headers: { Authorization: "b" } },
        },
      ]).success,
    ).toBe(false);
    expect(
      invokeContract["miko:frames:mount"].response.safeParse({ mountId: "m", url: "https://x/" })
        .success,
    ).toBe(false);
  });

  /**
   * Preferences are the CORE's (1.5.0): the theme and the rail layout are
   * the captain's choices about the app, not details of one window, so a
   * fresh window profile cannot forget them and a client other than this
   * renderer can read them.
   */
  it("carries the captain's preferences on the core surface, strictly shaped", () => {
    expect(invokeContract["miko:settings:appearance:get"].surface).toBe("core");
    expect(invokeContract["miko:settings:layout:get"].surface).toBe("core");
    expect(parseInvokeRequest("miko:settings:appearance:set", [{ theme: "light" }])).toEqual([
      { theme: "light" },
    ]);
    expect(() => parseInvokeRequest("miko:settings:appearance:set", [{ theme: "sepia" }])).toThrow(
      "malformed request",
    );
    expect(() =>
      parseInvokeRequest("miko:settings:appearance:set", [{ theme: "dark", scale: 2 }]),
    ).toThrow("malformed request");
    // A layout row written before Step 1 carries only the collapse record;
    // the two newer records default to empty rather than refusing the row.
    expect(
      parseInvokeRequest("miko:settings:layout:set", [{ collapsedPanels: { activity: false } }]),
    ).toEqual([{ collapsedPanels: { activity: false }, hiddenPanels: {}, placements: {} }]);
    expect(
      parseInvokeRequest("miko:settings:layout:set", [
        {
          collapsedPanels: {},
          hiddenPanels: { now: true },
          placements: { activity: { x: "right", y: "top" } },
        },
      ]),
    ).toEqual([
      {
        collapsedPanels: {},
        hiddenPanels: { now: true },
        placements: { activity: { x: "right", y: "top" } },
      },
    ]);
    expect(() =>
      parseInvokeRequest("miko:settings:layout:set", [
        { collapsedPanels: {}, placements: { activity: { x: "middle", y: "top" } } },
      ]),
    ).toThrow("malformed request");
    // The one value the host applies (1.6.0): a core channel and a core push
    // carrying the same shape, so the pushed value equals a fresh read.
    expect(invokeContract["miko:shell:preferences"].surface).toBe("core");
    expect(pushContract["miko:shell:preferences"].surface).toBe("core");
    expect(pushContract["miko:shell:preferences"].payload).toBe(
      invokeContract["miko:shell:preferences"].response,
    );
    expect(CORE_PUSH_CHANNELS).toContain("miko:shell:preferences");
    expect(() =>
      parseInvokeRequest("miko:settings:layout:set", [{ collapsedPanels: { activity: "no" } }]),
    ).toThrow("malformed request");
  });

  it("puts every channel on exactly one side of the core/host line", () => {
    expect(INVOKE_CHANNELS).toEqual(Object.keys(invokeContract));
    expect([...CORE_INVOKE_CHANNELS, ...HOST_INVOKE_CHANNELS].sort()).toEqual(
      [...INVOKE_CHANNELS].sort(),
    );
    const host = new Set<string>(HOST_INVOKE_CHANNELS);
    expect(CORE_INVOKE_CHANNELS.filter((channel) => host.has(channel))).toEqual([]);
  });

  /**
   * The host surface is the shell's own: the browser it opens links in, the
   * folder and file pickers, the whisper model it serves to the renderer, the login
   * item and the dock, what this app is on its Mac - the one holding
   * Firstmate, or a view of another (docs/view.md) - with its one push, and
   * the window's keys, which belong to the Mac whose keyboard pressed them
   * (docs/keyboard.md), and the two buttons of the notice over a window
   * whose command stopped, which start this program again or quit it
   * (docs/run.md, "When the command stops"), and whether the window holds
   * words not yet sent, which an app following its home's version waits on
   * before it starts again (docs/view.md, "Following the home's version").
   * A window's dial for its home's check before a move is its own too, made
   * from the network of the Mac it runs on (docs/devices.md, "The Ready list").
   * Everything else is the core's, so a channel added without a deliberate
   * classification lands on the protocol - and fails here if that was wrong.
   */
  it("keeps the host surface to the shell's own affordances", () => {
    expect([...HOST_INVOKE_CHANNELS].sort()).toEqual([
      // The administrator password never crosses the paired channel (docs/required-actions.md).
      "miko:admin-step:read",
      "miko:admin-step:run",
      "miko:app:choose-file",
      "miko:app:choose-folder",
      "miko:app:open-external",
      "miko:app:open-kept-files",
      "miko:app:open-runbook-folder",
      "miko:app:quit",
      // Reset Miko Crew quits this program and starts it again (docs/reset.md).
      "miko:app:reset",
      "miko:app:restart-command",
      // Wrapped's save sheet, on the window the person pressed Save picture in (docs/usage.md).
      "miko:app:save-picture",
      "miko:app:start-details",
      "miko:app:start-here",
      "miko:app:stop-command",
      // A browser window's own notifications, which the desktop app answers with none (docs/browser-door.md).
      "miko:browsers:notifications-here",
      "miko:browsers:notify-here",
      // INF-15581's approved plan: one call drawn in every page of this program, the card
      // overlay's panel included, and what those pages ask of the one holding it.
      "miko:call:ask",
      "miko:call:share",
      "miko:call:shared",
      // INF-17658's approved plan: a card's camera and microphone, opened by the window
      // whose Allow was pressed (docs/live-prototype-security.md, "Camera and microphone").
      "miko:capture:begin",
      "miko:capture:end",
      "miko:cards:open-saved-file",
      "miko:cards:open-task-folder",
      // A card's file saved into the Downloads of the computer whose window
      // the captain clicked Save in (docs/card-authoring.md, "Files for the captain").
      "miko:cards:save-file",
      // Save all: every file of a card into one new folder in that computer's Downloads.
      "miko:cards:save-files",
      // The picture viewer's Save to Downloads, into that computer's Downloads.
      "miko:cards:save-picture",
      // Save all on a task's Files tab: every listed file of its cards into one new folder there
      // (docs/task-card-tabs.md, "The Files tab").
      "miko:cards:save-task-files",
      "miko:cards:saved-files",
      "miko:cards:saved-task-files",
      // The card a click on its notification asked this window to open (docs/view.md, "Notifications").
      "miko:cards:take-notified",
      // The file viewer's view of a card's file, served in a frame of this window's own until it
      // closes (docs/card-authoring.md, "Files for the captain").
      "miko:cards:view-close",
      "miko:cards:view-file",
      "miko:cards:view-piece",
      // The window's unsent message lent to the card overlay, words the overlay kept with
      // no window to take them, and words the window gives back to be kept because it was
      // typed in as they came (docs/card-overlay.md, "The message box").
      "miko:composer:keep",
      "miko:composer:lent",
      "miko:composer:take-kept",
      // The controlling computer owns the file picker (docs/task-browser.md).
      "miko:devices:browser-files",
      // A move from a controlling window: only that computer's program may confirm the transfer of Secrets.
      "miko:devices:confirm-move",
      // Control it from here, once a home turned this computer's control back on: the window follows that grant, switching only itself (docs/view.md, "A computer that cannot control").
      "miko:devices:control-from-here",
      // The approved plan for several first mates on a desktop: the list this computer
      // keeps and the switch between them (docs/view.md, "Several first mates").
      "miko:devices:first-mates",
      // Following along once this computer's first mate's computer added it, at the first
      // launch (docs/view.md, "Following along").
      "miko:devices:follow-added",
      "miko:devices:join",
      "miko:devices:join-at",
      "miko:devices:join-held",
      "miko:devices:leave",
      "miko:devices:local-tailscale:get",
      "miko:devices:local-tailscale:logout",
      "miko:devices:local-tailscale:set",
      // Sharing settings and what this computer reads of itself for Set up from your first
      // mate's computer (docs/view.md, "Set up from your first mate's computer").
      "miko:devices:open-sharing",
      "miko:devices:reach",
      // Try it under the Controlling row while out of reach (docs/view.md, "Out of reach: another address").
      "miko:devices:reach-at",
      "miko:devices:screen-sharing",
      "miko:devices:secret-recovery",
      "miko:devices:set-up-here",
      // Try again on a Mac whose work could not be set up (docs/view.md, "A Mac that runs work").
      "miko:devices:set-up-work",
      "miko:devices:show-first-mate",
      // Take over from the copy this Mac keeps (docs/devices.md, "Taking over").
      "miko:devices:take-over",
      "miko:devices:this-mac",
      "miko:files:choose",
      "miko:files:inspect",
      "miko:frames:alive",
      "miko:frames:focused",
      "miko:frames:mount",
      "miko:frames:unmount",
      "miko:keyboard:keymap",
      "miko:keyboard:letter-ran",
      "miko:keyboard:offer",
      "miko:keyboard:panels",
      "miko:keyboard:record",
      // INF-4555's accepted plan: the key reminder's switch, this computer's own.
      "miko:keyboard:reminders",
      "miko:keyboard:reminders:set",
      "miko:keyboard:run",
      "miko:keyboard:save",
      "miko:keyboard:send",
      // INF-10846's approved plan: the yes a person gives at a work computer's own window, which
      // that computer's helper keeps, so no home's protocol carries it.
      "miko:local-yes:work-answer",
      "miko:local-yes:work-end",
      "miko:local-yes:work-get",
      // INF-7063's approved plan: the card overlay's switch and key, this computer's own,
      // and its panel's page; INF-7222's accepted plan adds its message box's hand-back.
      "miko:overlay:hand-back",
      "miko:overlay:hide",
      "miko:overlay:pointer",
      "miko:overlay:ready",
      "miko:overlay:settings",
      "miko:overlay:settings:set",
      "miko:overlay:shape",
      "miko:overlay:start",
      "miko:overlay:wide",
      // A panel's kept file in the same viewer, and its Save into Downloads on the computer whose
      // window asked (docs/personal-panels.md, "Files a panel shows").
      "miko:plugins:save-kept-file",
      "miko:plugins:view-kept-file",
      // The save sheet for Secrets history, metadata only, on the window the
      // captain chose it in (docs/secrets.md).
      "miko:secrets:export",
      "miko:update:unsent",
      "miko:voice:mic-access",
      "miko:voice:open-mic-settings",
      // This Mac's voice helper and the recordings the window hands it
      // (docs/architecture.md section 8).
      "miko:voice:recognizer",
      "miko:voice:transcribe",
      "miko:voice:warm-up",
      "miko:voice:window-failure",
      // The window's own menu for a right click on a task's page (docs/task-browser.md, "Copy").
      "miko:window:browser-menu",
      // The window's own buttons where the app draws them (design skill
      // readme, "Linux desktop conventions").
      "miko:window:control",
      // The card's Copy beside Annotate (docs/card-threads.md, "Pointing at a card").
      "miko:window:copy",
      // The window's fence, pushed back behind every push sent before it.
      "miko:window:fence",
      // How long this computer went untouched, for a card's seen report (src/main/presence.ts).
      "miko:window:idle",
      // INF-21934's approved plan: whether the window is parked past a display's edge.
      "miko:window:parked",
      // Whether someone is at this computer, for the ambient music (src/main/presence.ts).
      "miko:window:presence",
      // The Mac window's see-through material taken away under a page that covers it (docs/translucent-window.md, "Truly solid").
      "miko:window:solid",
      "miko:window:state",
    ]);
    const corePush = new Set<string>(CORE_PUSH_CHANNELS);
    expect(PUSH_CHANNELS.filter((channel) => !corePush.has(channel))).toEqual([
      // INF-1348: desktop-only grouping leaves the paired core contract unchanged.
      "miko:events",
      // The window told to open the card a click on its notification asked for (docs/view.md, "Notifications").
      "miko:cards:notified",
      "miko:devices:this-mac",
      "miko:devices:first-mates",
      "miko:devices:local-tailscale",
      "miko:keyboard:command",
      // INF-3547's accepted plan, piece 2: a movement key handed to the frame holding focus.
      "miko:keyboard:move",
      "miko:keyboard:taken",
      "miko:keyboard:keymap",
      "miko:keyboard:recorded",
      "miko:keyboard:reminders",
      "miko:keyboard:next",
      // INF-7063's approved plan: the card overlay's switch, and its panel told to let go.
      "miko:overlay:settings",
      // INF-15581's approved plan: the call on in another page, and an ask for the page holding it.
      "miko:call:shared",
      "miko:call:asked",
      "miko:overlay:leave",
      // INF-7222's accepted plan: the window asked for its unsent message, given it back,
      // and told words are kept (docs/card-overlay.md, "The message box").
      "miko:composer:lend-ask",
      "miko:composer:hand-back",
      "miko:composer:kept",
      "miko:window:state",
      // INF-21934's approved plan: the window parked past a display's edge, or back.
      "miko:window:parked",
      "miko:window:presence",
      // INF-17658's approved plan: a card's capture ended by the computer locking, sleeping or another window.
      "miko:capture:ended",
      "miko:window:fence",
      // INF-10846's approved plan: the yes a work computer's own helper keeps, told to its window.
      "miko:local-yes:work",
    ]);
  });

  /**
   * What a paired view may ask over the connection (docs/connection.md):
   * what the captain does on the stage of another Mac, the reads that draw
   * it, and the automation rules that run there (docs/automation.md). Every other core channel stays home's, so a channel added
   * without a deliberate classification is refused to views - and widening
   * this list fails here until it is meant.
   */
  it("lets a paired view ask every request but what stays on the first mate's own computer", () => {
    for (const channel of CORE_INVOKE_CHANNELS)
      expect(["views", "home", "work"], channel).toContain(invokeContract[channel].reach);
    for (const channel of HOST_INVOKE_CHANNELS)
      expect("reach" in invokeContract[channel], channel).toBe(false);
    expect([...VIEW_INVOKE_CHANNELS].sort()).toEqual([
      "miko:accounts:add",
      "miko:accounts:allowance-reader",
      "miko:accounts:allowance-reader-check",
      "miko:accounts:budget",
      "miko:accounts:custom:address",
      "miko:accounts:custom:cancel",
      "miko:accounts:custom:check",
      "miko:accounts:custom:connect",
      "miko:accounts:custom:discover",
      "miko:accounts:custom:file",
      "miko:accounts:custom:file:set",
      "miko:accounts:custom:list",
      "miko:accounts:custom:prepare",
      "miko:accounts:custom:profiles",
      "miko:accounts:custom:recheck",
      "miko:accounts:custom:review",
      "miko:accounts:custom:save",
      "miko:accounts:keep-going",
      "miko:accounts:list",
      "miko:accounts:pin",
      "miko:accounts:remove",
      "miko:accounts:rename",
      "miko:accounts:set-enabled",
      "miko:accounts:sign-in",
      "miko:accounts:try-again",
      "miko:accounts:use-on",
      "miko:accounts:use-saved-reset",
      "miko:accounts:use-saved-resets",
      "miko:app:first-run",
      "miko:app:first-run:crew-word",
      "miko:app:healthcheck",
      "miko:app:reset-scope",
      "miko:auth:cancel",
      "miko:auth:missing-clients",
      "miko:auth:prompt-reply",
      "miko:auth:providers",
      "miko:automation:apply",
      "miko:automation:delete",
      "miko:automation:history",
      "miko:automation:kept",
      "miko:automation:kept-check",
      "miko:automation:kept-forget",
      "miko:automation:kept-remove",
      "miko:automation:labels",
      "miko:automation:list",
      "miko:automation:notes",
      "miko:automation:notes-save",
      "miko:automation:pause-all",
      "miko:automation:preview",
      "miko:automation:save",
      "miko:automation:state",
      "miko:automation:watch-preview",
      "miko:batches:list",
      "miko:browser:ask",
      "miko:browser:input",
      "miko:browser:places",
      "miko:browser:private-sites",
      "miko:browser:private-sites:add",
      "miko:browser:private-sites:remove",
      "miko:browser:reopen",
      "miko:browser:return",
      "miko:browser:sign-ins",
      "miko:browser:sign-ins:add-login",
      "miko:browser:sign-ins:automatic",
      "miko:browser:sign-ins:remove",
      "miko:browser:sign-ins:remove-all",
      "miko:browser:size",
      "miko:browser:stop",
      "miko:browser:take",
      "miko:browser:unwatch",
      "miko:browser:watch",
      "miko:browsers:any-device",
      "miko:browsers:frame-mount",
      "miko:browsers:frame-unmount",
      "miko:browsers:invite",
      "miko:browsers:list",
      "miko:browsers:push",
      "miko:browsers:push-key",
      "miko:browsers:remove",
      "miko:browsers:stop",
      "miko:browsers:tailscale-certificate",
      "miko:browsers:tailscale-permission",
      "miko:call:audio",
      "miko:call:card",
      "miko:call:end",
      "miko:call:moved",
      "miko:call:now",
      "miko:call:output",
      "miko:call:shown",
      "miko:call:start",
      "miko:card-link-input:card",
      "miko:card-link-input:counts",
      "miko:card-link-input:remove",
      "miko:card-links:card",
      "miko:card-links:create",
      "miko:card-links:end",
      "miko:card-links:get",
      "miko:card-links:post",
      "miko:card-links:post-switch",
      "miko:card-links:preview",
      "miko:card-links:show-decision",
      "miko:card-links:update",
      "miko:cards:act",
      "miko:cards:build-menu",
      "miko:cards:close",
      "miko:cards:data",
      "miko:cards:draft",
      "miko:cards:drafts",
      "miko:cards:file",
      "miko:cards:library",
      "miko:cards:list",
      "miko:cards:log",
      "miko:cards:media",
      "miko:cards:minimize",
      "miko:cards:note-done",
      "miko:cards:open-page",
      "miko:cards:past",
      "miko:cards:picture",
      "miko:cards:places",
      "miko:cards:reply",
      "miko:cards:review-models",
      "miko:cards:seen",
      "miko:cards:seen-update",
      "miko:cards:show",
      "miko:cards:show-past",
      "miko:cards:sync",
      "miko:cards:thread",
      "miko:cards:typeface",
      "miko:claude-policy:get",
      "miko:computers:container-apps",
      "miko:computers:directions",
      "miko:computers:presence",
      "miko:computers:resources",
      "miko:conversation:last-turn",
      "miko:conversation:state",
      "miko:conversation:take-back",
      "miko:conversation:thread",
      "miko:converse",
      "miko:crew:counts",
      "miko:decisions:key:remove",
      "miko:decisions:key:set",
      "miko:decisions:use:set",
      "miko:devices:add",
      "miko:devices:added-address:add",
      "miko:devices:added-address:remove",
      "miko:devices:address:set",
      "miko:devices:addresses",
      "miko:devices:app-follow",
      "miko:devices:carry-on",
      "miko:devices:change-address",
      "miko:devices:custom:address",
      "miko:devices:custom:cancel",
      "miko:devices:custom:check",
      "miko:devices:custom:connect",
      "miko:devices:custom:discover",
      "miko:devices:custom:profiles",
      "miko:devices:custom:recheck",
      "miko:devices:custom:review",
      "miko:devices:custom:save",
      // Fix it on a Mac's row, and what a Mac's window found of its work (docs/devices.md, "A Mac that has not finished setting up").
      "miko:devices:fix-work",
      "miko:devices:fold",
      "miko:devices:forge-sign-in",
      "miko:devices:forge-sign-in-browser",
      "miko:devices:forge-sign-in-cli",
      "miko:devices:forge-sign-in-key",
      "miko:devices:forge-sign-out",
      "miko:devices:hours",
      "miko:devices:invite",
      "miko:devices:keep",
      "miko:devices:list",
      "miko:devices:mac-prompt",
      "miko:devices:mac-questions",
      "miko:devices:nearby",
      "miko:devices:own-name",
      "miko:devices:phone-tailscale",
      "miko:devices:push",
      "miko:devices:remove",
      "miko:devices:rename",
      "miko:devices:restart",
      "miko:devices:runs-on",
      "miko:devices:screen-address",
      "miko:devices:set-ability",
      "miko:devices:set-hours",
      "miko:devices:set-scheduler",
      "miko:devices:shown",
      "miko:devices:sign-in",
      "miko:devices:sign-in:answer",
      "miko:devices:sign-in:cancel",
      "miko:devices:sign-ins",
      "miko:devices:sign-out",
      "miko:devices:stop",
      "miko:devices:stop-command",
      "miko:devices:tailscale:devices",
      "miko:devices:tailscale:get",
      "miko:devices:tailscale:logout",
      "miko:devices:tailscale:set",
      "miko:devices:try-again",
      "miko:devices:update",
      "miko:devices:update-app",
      "miko:devices:update-later",
      "miko:devices:work-setup",
      "miko:feed:recent",
      "miko:firstmate:interrupt",
      "miko:firstmate:try-again",
      "miko:forges:cancel",
      "miko:forges:changes",
      "miko:forges:commit-identity",
      "miko:forges:list",
      "miko:forges:projects",
      "miko:forges:projects-listed",
      "miko:forges:sign-in",
      "miko:forges:sign-in-browser",
      "miko:forges:sign-in-cli",
      "miko:forges:sign-in-key",
      "miko:forges:sign-out",
      // docs/view.md, Settings on a view: the command owns startup, but Dock stays local.
      "miko:home-login:get",
      "miko:home-move:cancel",
      "miko:home-move:look-for-space",
      "miko:home-move:now",
      "miko:home-move:ready",
      "miko:home-move:start",
      "miko:home-move:start-here",
      "miko:home-reset:start",
      "miko:home-update:install",
      "miko:home-update:later",
      "miko:home-update:status",
      "miko:integrations:add",
      "miko:integrations:bank:app",
      "miko:integrations:bank:aspsps",
      "miko:integrations:bank:link-cancel",
      "miko:integrations:bank:link-finish",
      "miko:integrations:bank:link-start",
      "miko:integrations:bank:prepare",
      "miko:integrations:check",
      "miko:integrations:clickup:connect",
      "miko:integrations:client",
      "miko:integrations:cloud",
      "miko:integrations:configure",
      "miko:integrations:discord",
      "miko:integrations:eboekhouden:connect",
      // Issue 2439: the client file is removed from a window on another computer too.
      "miko:integrations:forget-client",
      "miko:integrations:forget-place",
      "miko:integrations:group-rule",
      "miko:integrations:inbox-link",
      "miko:integrations:list",
      "miko:integrations:onepassword:connect",
      "miko:integrations:onepassword:desktop",
      "miko:integrations:onepassword:fields",
      "miko:integrations:onepassword:items",
      "miko:integrations:onepassword:resolve",
      "miko:integrations:onepassword:vaults",
      // INF-14501's approved plan, part 2: the answer to a sign-in that came back as another Google account.
      "miko:integrations:other-account",
      "miko:integrations:places",
      "miko:integrations:remove",
      "miko:integrations:rule",
      "miko:integrations:rules",
      "miko:integrations:secret",
      "miko:integrations:sign-in",
      "miko:integrations:sign-in-again",
      "miko:integrations:sign-in-cancel",
      "miko:integrations:sign-in-page",
      "miko:integrations:sign-in-return",
      "miko:knowledge:collections",
      "miko:knowledge:concepts",
      "miko:knowledge:direction",
      "miko:knowledge:direction:set",
      "miko:knowledge:directions",
      "miko:knowledge:enabled",
      "miko:knowledge:entry",
      "miko:knowledge:findings",
      "miko:knowledge:graph",
      "miko:knowledge:refs",
      "miko:knowledge:uses",
      "miko:live-voice:key:remove",
      "miko:live-voice:key:set",
      "miko:live-voice:openai-key:remove",
      "miko:live-voice:openai-key:set",
      "miko:live-voice:sample",
      "miko:models:available",
      "miko:models:check",
      "miko:models:reasoning:persistent:set",
      "miko:models:reasoning:set",
      "miko:models:slots",
      "miko:models:slots:reset",
      "miko:models:slots:set",
      "miko:models:speed:set",
      // INF-7521's approved plan: a paired window reads back a picture the captain sent.
      "miko:pictures:sent",
      // INF-6295: a phone draws the app's own panels the computer shows.
      "miko:plugins:allow",
      "miko:plugins:app-panel-files",
      "miko:plugins:app-panels",
      // INF-3660's plan, "Your panels, in every window": a panel asks the first mate from any window.
      "miko:plugins:ask-again",
      "miko:plugins:ask-firstmate",
      "miko:plugins:db",
      "miko:plugins:fetch",
      "miko:plugins:files",
      "miko:plugins:integrations",
      "miko:plugins:invoke",
      // A panel's kept file, read by the window whose panel page the captain pressed, as
      // `miko:cards:file` is (docs/personal-panels.md, "Files a panel shows").
      "miko:plugins:kept-file",
      "miko:plugins:library",
      "miko:plugins:personal:list",
      "miko:plugins:personal:mounts",
      // A panel the captain pressed in from any window may start sound on its later loads
      // (docs/live-prototype-security.md, "Sound").
      "miko:plugins:pressed",
      "miko:plugins:remove",
      "miko:plugins:retry",
      // The captain asked why the Batches panel on another device shows no Start or Pause:
      // a panel's granted setting change from any window (panel-settings-from-a-view).
      "miko:plugins:settings:change",
      "miko:plugins:update",
      "miko:policy:get",
      "miko:projects:list",
      "miko:projects:rename",
      "miko:projects:suggest-tags",
      "miko:projects:tag-check",
      "miko:projects:tag-checks",
      "miko:projects:tags",
      "miko:quota:models",
      "miko:quota:opened",
      "miko:quota:refresh",
      "miko:quota:snapshot",
      "miko:repos:apply-file-settings",
      "miko:repos:batch-answer",
      "miko:repos:batch-control",
      "miko:repos:batch-name-files",
      "miko:repos:configure",
      "miko:repos:folder",
      "miko:repos:folder:set",
      "miko:repos:list",
      "miko:repos:move",
      "miko:repos:removal",
      "miko:repos:remove",
      "miko:repos:setup",
      "miko:retention:delete-outside",
      "miko:retention:kept-files:computers",
      "miko:retention:kept-files:get",
      "miko:retention:kept-files:remove",
      "miko:retention:kept-files:set",
      "miko:retention:purge",
      "miko:retention:scope",
      "miko:retention:set-aside:get",
      "miko:retention:set-aside:remove",
      "miko:runbooks:files",
      "miko:runbooks:read",
      ...pairedSecretsChannels,
      "miko:settings:added-panels:get",
      "miko:settings:added-panels:remove",
      "miko:settings:added:turn-on",
      "miko:settings:added:update",
      "miko:settings:appearance:get",
      "miko:settings:cost-limit:get",
      "miko:settings:cost-limit:set",
      "miko:settings:crew-actions:get",
      "miko:settings:crew-actions:set",
      "miko:settings:crew-grouping:get",
      "miko:settings:crew-grouping:set",
      "miko:settings:current",
      "miko:settings:decisions",
      "miko:settings:decisions:set",
      "miko:settings:firstmate-account:get",
      "miko:settings:firstmate-account:set",
      "miko:settings:firstmate-model:get",
      "miko:settings:firstmate-model:set",
      "miko:settings:hooks:change",
      "miko:settings:hooks:file",
      "miko:settings:hooks:get",
      "miko:settings:image-generation:get",
      "miko:settings:image-generation:set",
      "miko:settings:layout:get",
      "miko:settings:listings:add",
      "miko:settings:listings:copies",
      "miko:settings:listings:find",
      "miko:settings:listings:get",
      "miko:settings:listings:link",
      "miko:settings:listings:look",
      "miko:settings:listings:mine",
      "miko:settings:listings:picture",
      "miko:settings:live-voice",
      "miko:settings:live-voice:set",
      "miko:settings:live-voice:style",
      "miko:settings:local-orchestrator:get",
      "miko:settings:local-orchestrator:set",
      "miko:settings:notifications:get",
      "miko:settings:notifications:set",
      "miko:settings:own-list:get",
      "miko:settings:own-list:join",
      "miko:settings:own-list:remove",
      "miko:settings:own-themes:get",
      "miko:settings:personal-resources:get",
      "miko:settings:personal-resources:set",
      "miko:settings:project-panels:apply",
      "miko:settings:project-panels:get",
      "miko:settings:project-panels:set",
      "miko:settings:routing:get",
      "miko:settings:routing:set",
      "miko:settings:runbooks:apply",
      "miko:settings:runbooks:copy",
      "miko:settings:runbooks:get",
      "miko:settings:runbooks:remove",
      "miko:settings:runbooks:set",
      "miko:settings:share",
      "miko:settings:sharing:ask",
      "miko:settings:sharing:get",
      "miko:settings:sharing:phone",
      "miko:settings:sharing:preview",
      "miko:settings:sharing:report",
      "miko:settings:sharing:report-preview",
      "miko:settings:sharing:set",
      "miko:settings:sharing:viewed",
      "miko:settings:summary-point:get",
      "miko:settings:summary-point:set",
      "miko:settings:usage-connection:get",
      "miko:settings:usage-connection:remove",
      "miko:settings:usage-connection:save",
      "miko:settings:video-generation:get",
      "miko:settings:video-generation:set",
      "miko:settings:web-search:add",
      "miko:settings:web-search:get",
      "miko:settings:web-search:remove",
      "miko:settings:web-search:set",
      "miko:shell:preferences",
      "miko:sql:query",
      "miko:standby:keep-home",
      "miko:standby:keep-secrets",
      "miko:standby:list",
      "miko:standby:name",
      "miko:standby:other-home",
      "miko:standby:ready",
      "miko:star:get",
      "miko:star:opened",
      "miko:task:abort",
      "miko:task:close-done",
      "miko:task:delete",
      "miko:task:interrupt",
      "miko:task:move",
      "miko:task:move-options",
      // INF-3127: a paired phone pins a task to the top of Tasks as the Mac does.
      "miko:task:pin",
      "miko:task:run",
      "miko:task:steer",
      "miko:task:switch-effort",
      "miko:task:switch-model",
      "miko:task:switch-options",
      "miko:task:tags",
      // Your asks (docs/task-board.md): another computer's board draws the view as the home's does.
      "miko:tasks:asks",
      "miko:tasks:board",
      "miko:tasks:crewmate",
      "miko:tasks:crewmate:live",
      "miko:tasks:crewmate:picture",
      "miko:tasks:crewmate:result",
      "miko:tasks:detail",
      "miko:tasks:keys",
      "miko:tasks:opened",
      "miko:tasks:search",
      "miko:tasks:secret",
      "miko:usage:reporting",
      "miko:usage:summary",
      "miko:usage:task-costs",
      "miko:usage:tasks",
      "miko:usage:wrapped",
      "miko:usage:wrapped-refusal",
      "miko:view:answer",
      "miko:view:tailscale",
      "miko:window:front",
      "miko:window:someone-here",
    ]);
  });

  /**
   * What a computer that runs work asks about a conversation it holds
   * (src/shared/work.ts): one request per tool callback - the change and
   * artifact tools among them, which the home does with its own sign-in,
   * the knowledge pair, which reads and writes the home's knowledge, and
   * the integrations requests, which the integrations command asks, the files
   * pair, which the files command asks (docs/files.md), and the
   * shared-card pair that reads one card and corrects a required action's
   * words (INF-2214, docs/card-threads.md "Shared cards"), the start of a
   * program its crewmate needs (INF-3022, docs/programs.md) - a card picture, a
   * job's end, the numbered events, what a task's browser there tells the
   * home, the private sites list and the home's browser engine key it reads,
   * an unsafe data reader's integrations and web reads, which the home answers
   * under the reader's own fences (docs/agents-reach.md, "An unsafe data
   * reader"), what a bare task command shows of its task and the captain's
   * conversation in a review window (docs/axi-commands.md), and nothing a view
   * or the window asks.
   */
  it("lets a computer that runs work ask only the work requests", () => {
    expect([...WORK_INVOKE_CHANNELS].sort()).toEqual([
      "miko:work:action-gate",
      "miko:work:ask-integrations-ahead",
      "miko:work:browser",
      "miko:work:browser-event",
      "miko:work:browser-frame",
      "miko:work:browser-policy",
      "miko:work:browser-sign-in",
      "miko:work:card",
      "miko:work:card-refused",
      "miko:work:check-change",
      "miko:work:close-card",
      "miko:work:conversation",
      "miko:work:copy-file",
      "miko:work:download-artifact",
      "miko:work:events",
      "miko:work:files",
      "miko:work:followup",
      "miko:work:github-read",
      "miko:work:github-write",
      "miko:work:handover-file",
      "miko:work:image-choice",
      "miko:work:image-usage",
      "miko:work:integrations",
      "miko:work:job-exit",
      "miko:work:knowledge",
      "miko:work:media",
      "miko:work:memory-stopped",
      "miko:work:open-change",
      "miko:work:persistent",
      "miko:work:persistent-note",
      "miko:work:picture",
      "miko:work:policy",
      "miko:work:prepare-change",
      "miko:work:private-sites",
      "miko:work:progress",
      "miko:work:read-card",
      "miko:work:read-workflow",
      "miko:work:reader-integrations",
      "miko:work:reader-use-integration",
      "miko:work:record-knowledge",
      "miko:work:reply",
      "miko:work:report",
      "miko:work:revise-required-action",
      "miko:work:secret-ask",
      "miko:work:secret-bring",
      "miko:work:secret-take",
      "miko:work:secret-use",
      "miko:work:secrets",
      "miko:work:show-merge-card",
      "miko:work:sign-in",
      "miko:work:sign-ins",
      "miko:work:silent",
      "miko:work:speed",
      "miko:work:speed-note",
      "miko:work:sql",
      "miko:work:start-program",
      "miko:work:tailscale",
      "miko:work:task-command-facts",
      "miko:work:tasks",
      "miko:work:typeface",
      "miko:work:use-integration",
      "miko:work:video-choice",
      "miko:work:video-usage",
      "miko:work:web-read",
      "miko:work:web-search-choice",
      "miko:work:web-search-service",
      "miko:work:web-search-usage",
    ]);
    for (const channel of WORK_INVOKE_CHANNELS)
      expect(VIEW_INVOKE_CHANNELS as readonly string[]).not.toContain(channel);
  });

  // INF-1352's plan, the captain's answer one_rule=every-view: a view asks everything but
  // what stays with the first mate's own computer: its Secrets and own hardware. Piece 2
  // brings its devices and Knowledge to every view; piece 3 moves a task's browser to every
  // view: watched, sized and driven from any window.
  it("keeps on the first mate's computer only what is that computer's own", () => {
    const stays = CORE_INVOKE_CHANNELS.filter(
      (channel) => invokeContract[channel].reach === "home",
    );
    const views = new Set<string>(VIEW_INVOKE_CHANNELS);
    expect(stays.length).toBeGreaterThan(0);
    for (const channel of stays) expect(views.has(channel), channel).toBe(false);
    for (const prefix of ["miko:voice:status", "miko:secrets:rehearse"])
      expect(stays.filter((channel) => channel === prefix)).toEqual([prefix]);
    for (const channel of [
      "miko:browser:watch",
      "miko:browser:size",
      "miko:browser:input",
      "miko:browser:take",
      "miko:browser:ask",
      "miko:browser:return",
      // Point at's outline read: a view on another computer marks the picture it already has.
      "miko:browser:places",
    ])
      expect(views.has(channel), channel).toBe(true);
    // Each signed-in Settings read a view of any first mate opens.
    for (const channel of [
      "miko:accounts:list",
      "miko:settings:routing:get",
      "miko:repos:list",
      "miko:devices:list",
      "miko:knowledge:enabled",
    ])
      expect(views.has(channel), channel).toBe(true);
  });

  // INF-1109's accepted Secrets boundary (docs/secrets.md, "Remote decisions"): a view asks only
  // the Secrets requests every paired view asks, whatever started its first mate. INF-7970's
  // approved plan, part 1, adds Settings -> Secrets ("From a window on another computer"); a use's
  // rehearsal stays on the first mate's computer.
  it("keeps a Secrets use's rehearsal on the first mate's computer", () => {
    const secrets = CORE_INVOKE_CHANNELS.filter((channel) => channel.startsWith("miko:secrets:"));
    const home = secrets.filter((channel) => invokeContract[channel].reach === "home");
    expect(home.length).toBeGreaterThan(0);
    for (const channel of home) expect(isViewInvokeChannel(channel), channel).toBe(false);
    expect(secrets.filter((one) => invokeContract[one].reach === "views").sort()).toEqual([
      ...pairedSecretsChannels,
    ]);
  });
});

describe("the version rule (docs/contract.md)", () => {
  it("answers everything to the home's own major, and only reads to any other", () => {
    expect(contractAccess("3.4.1", "3.0.0")).toBe("full");
    expect(contractAccess("3.0.0", "3.9.2")).toBe("full");
    expect(contractAccess("2.17.0", "3.0.0")).toBe("read");
    expect(contractAccess("1.99.0", "3.0.0")).toBe("read");
    expect(contractAccess("0.1.0", "3.0.0")).toBe("read");
    expect(contractAccess("4.0.0", "3.9.2")).toBe("read");
  });

  it("reads a version it cannot parse as reads only", () => {
    for (const version of ["", "3", "3.0", "v3.0.0", "3.0.0-alpha.1", "x.0.0"])
      expect(contractAccess(version, "3.0.0")).toBe("read");
  });

  it("lets a computer that runs work take new work only on the home's own major", () => {
    expect(takesWork("3.4.1", "3.0.0")).toBe(true);
    expect(takesWork("3.0.0", "3.9.2")).toBe(true);
    // INF-416 L: a computer that runs work must update across a major (INF-1649 keeps it strict).
    expect(contractAccess("2.17.0", "3.0.0")).toBe("read");
    expect(takesWork("2.17.0", "3.0.0")).toBe(false);
    expect(takesWork("4.0.0", "3.9.2")).toBe(false);
    for (const version of ["", "3", "v3.0.0", "3.0.0-alpha.1"])
      expect(takesWork(version, "3.0.0")).toBe(false);
    expect(takesWork(PROTOCOL_VERSION)).toBe(true);
  });

  it("gives work only to a computer that speaks the contract placed work began at, or later", () => {
    const [major, minor] = PLACED_WORK_SINCE.split(".").map(Number);
    expect(takesWork(PLACED_WORK_SINCE, PLACED_WORK_SINCE)).toBe(true);
    expect(takesWork(`${major}.${(minor ?? 0) + 3}.0`, PLACED_WORK_SINCE)).toBe(true);
    if (minor) expect(takesWork(`${major}.${minor - 1}.9`, `${major}.${minor + 1}.0`)).toBe(false);
  });

  // INF-1649, the captain's direction A: a floor for every view while work computers stay strict,
  // in both directions ("Yes, both directions").
  it("lets a view change things from the home's floor up to the home's major, and work only on its own", () => {
    const home = { homeFloor: 11 };
    expect(contractAccess("11.0.0", "12.0.0", home)).toBe("full");
    expect(contractAccess("12.3.0", "12.0.0", home)).toBe("full");
    expect(contractAccess("10.1.0", "12.0.0", home)).toBe("read");
    // The same versions as work: the strict same-major rule.
    expect(contractAccess("11.0.0", "12.0.0")).toBe("read");
    // A newer view against an older home: only when the floor its hello said reaches that home.
    expect(contractAccess("13.0.0", "12.0.0", { ...home, clientFloor: 12 })).toBe("full");
    expect(contractAccess("13.0.0", "12.0.0", { ...home, clientFloor: 11 })).toBe("full");
    expect(contractAccess("13.0.0", "12.0.0", { ...home, clientFloor: 13 })).toBe("read");
    expect(contractAccess("13.0.0", "12.0.0", home)).toBe("read");
    for (const version of ["", "12", "v12.0.0", "12.0.0-alpha.1"])
      expect(contractAccess(version, "12.0.0", { ...home, clientFloor: 0 })).toBe("read");
  });

  it("names the side a view outside the window updates", () => {
    expect(sideToUpdate("read", "11.0.0", "13.0.0")).toBe("this");
    expect(sideToUpdate("read", "13.0.0", "11.0.0")).toBe("home");
    expect(sideToUpdate("full", "11.0.0", "12.0.0")).toBeNull();
    expect(sideToUpdate("read", "x", "12.0.0")).toBeNull();
  });

  // INF-4012 piece 2: a view reading only keeps its message box on when the home hears its words.
  it("lets a view reading only message a home that lists the change, or one on a newer major", () => {
    expect(homeHearsWhileReading("13.0.0", [MESSAGES_WHILE_READING], "15.0.0")).toBe(true);
    // The next major folds every name this view's major lists, so it is not named any more.
    expect(homeHearsWhileReading("16.0.0", [], "15.2.0")).toBe(true);
    // Major 16 folded the name in, so a view on a later major reads that home by its number.
    expect(homeHearsWhileReading("16.0.0", [], "17.0.0")).toBe(true);
    expect(homeHearsWhileReading("13.4.0", [], "15.0.0")).toBe(false);
    expect(homeHearsWhileReading("15.1.0", null, "15.0.0")).toBe(false);
    // Before the home's welcome there is no version or list to trust.
    expect(homeHearsWhileReading(undefined, undefined, "15.0.0")).toBe(false);
  });

  // Major 16 folded its named additions in and kept views, so a side on major 15 is still read by the names it lists.
  it("reads an addition folded into major 16 by the other side's version, or by its list on major 15", () => {
    expect(hasSince16("16.0.0", [], "card-files")).toBe(true);
    expect(hasSince16("17.2.0", null, "card-files")).toBe(true);
    expect(hasSince16("15.0.0", ["card-files"], "card-files")).toBe(true);
    expect(hasSince16("15.9.0", ["font-choice"], "card-files")).toBe(false);
    expect(hasSince16("15.9.0", [], "card-files")).toBe(false);
    // Before the other side's hello or welcome there is no version or list to trust.
    expect(hasSince16(undefined, undefined, "card-files")).toBe(false);
    expect(hasSince16(null, null, "card-files")).toBe(false);
  });

  it("measures a view against this contract's own floor when the home names none", () => {
    expect(contractAccess(`${VIEW_FLOOR}.0.0`, PROTOCOL_VERSION, {})).toBe("full");
    expect(contractAccess(`${VIEW_FLOOR - 1}.0.0`, PROTOCOL_VERSION, {})).toBe("read");
  });

  it("measures against this contract when no home version is given", () => {
    expect(contractAccess(PROTOCOL_VERSION)).toBe("full");
    const [major] = PROTOCOL_VERSION.split(".");
    expect(contractAccess(`${Number(major) - 1}.0.0`)).toBe("read");
    expect(contractAccess(`${Number(major) + 1}.0.0`)).toBe("read");
  });
});

// INF-169 F8: already published computers do not advertise a channel they never had.
it("gates shared stories above every previously published 8.x version", () => {
  for (const version of ["8.7.0", "8.8.0", "8.9.0", "8.10.0", "8.11.0", "8.12.0"])
    expect(speaksChangePresentations(version)).toBe(false);
  expect(speaksChangePresentations(CHANGE_PRESENTATIONS_SINCE)).toBe(true);
  expect(speaksChangePresentations(PROTOCOL_VERSION)).toBe(true);
});
