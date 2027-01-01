import type { CoreInvokeChannel } from "@shared/ipc";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { freshDatabase } from "../../../tests/helpers/database";
import { FIRSTMATE_TOOL_TIMEOUT_MS } from "../orchestrator/boundedFirstmateTools";
import { CommandWaits, commandStore } from "../orchestrator/commandWaits";
import { COMMAND_WAIT_MS } from "../session/stillRunning";
import { InboxStore } from "../storage/inboxStore";
import { SettingsStore } from "../storage/settingsStore";
import { CHANGE_LINE_LIMIT_MS, ChangeLines } from "./changeLines";

// Intent: outside issue #2549, whose reporter read that the model had run out of time while an
// unanswered computer held the line: the first mate says what its command waits for.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
});
afterEach(() => {
  vi.useRealTimers();
});

/** The first mate's app_change of an account on the computer named Studio, which never answers. */
function changesOnStudio() {
  const db = freshDatabase();
  const settings = new SettingsStore(db);
  const inbox = new InboxStore(db);
  const waits = new CommandWaits<null>({
    now: () => Date.now(),
    disposed: () => false,
    heldTurn: () => null,
    asksOf: () => [],
    store: () => commandStore(settings, inbox),
    drain: () => {},
  });
  const lines = new ChangeLines((id) => (id === "d-1" ? "Studio" : undefined));
  const tool = waits.bound({
    name: "app_change",
    run: (params: unknown, signal?: AbortSignal) =>
      lines.ask(
        "miko:accounts:rename",
        ["acct_1", (params as { value: { label: string } }).value.label, "d-1"],
        "account-rename",
        { kind: "firstmate", wake: "captain", signal },
        () => new Promise<never>(() => {}),
      ),
  } as unknown as Parameters<typeof waits.bound>[0]);
  return (label: string) => tool.run({ action: "account-rename", value: { label } });
}

it("names the computer a command waits for once it leaves its turn", async () => {
  const rename = changesOnStudio();
  const answer = rename("Work");
  await vi.advanceTimersByTimeAsync(COMMAND_WAIT_MS);
  expect((await answer).text).toContain("It waits for Studio to answer.");
});

it("names the earlier change a command waits behind", async () => {
  const rename = changesOnStudio();
  void rename("One");
  void rename("Two");
  void rename("Three");
  const fourth = rename("Four");
  // The first two each let their line go after a minute; at two minutes all four left their turns.
  await vi.advanceTimersByTimeAsync(COMMAND_WAIT_MS);
  await fourth;
  await vi.advanceTimersByTimeAsync(30_000);
  expect((await rename("Four")).text).toContain(
    "It has changed nothing yet: it waits its turn behind an earlier change, account-rename on Studio, which has had no answer for 30 seconds.",
  );
});

// The rule its fix must hold: a change that waits on another computer never holds this computer's own.
it.each<[CoreInvokeChannel, unknown[]]>([
  ["miko:devices:tailscale:set", [{ enabled: true, deviceId: "d-1" }]],
  ["miko:accounts:use-saved-reset", ["acct_1", { deviceId: "d-1" }]],
  ["miko:retention:delete-outside", []],
  ["miko:retention:kept-files:set", ["week"]],
])(
  "lets this computer's own change run while %s waits on another computer",
  async (channel, args) => {
    const lines = new ChangeLines(() => undefined);
    void lines.ask(channel, args, "direction", undefined, () => new Promise<never>(() => {}));
    let saved = false;
    void lines.ask("miko:knowledge:direction:set", [], "direction", undefined, async () => {
      saved = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(saved).toBe(true);
  },
);

// Intent: INA-804, 1 January 2027, and this fork's earlier limit: a first mate's call that waits
// behind a stuck change is answered before its own time runs out.
it("lets the next change start before a first mate's call gives up", () => {
  expect(CHANGE_LINE_LIMIT_MS).toBeLessThan(FIRSTMATE_TOOL_TIMEOUT_MS);
});
