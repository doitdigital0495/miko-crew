import { describe, expect, it } from "vitest";
import {
  appToolNamesFor,
  appToolsNamedIn,
  cardMarkupIn,
  channelIn,
  hasHook,
  hasHookClass,
  hookSelector,
  hookValue,
  OWN_IDENTITY,
  ownChannel,
  ownHostModule,
  readSpellings,
  spellingFor,
  spellingOfMacApp,
  workLabelOf,
  workLabels,
} from "./codeNames";
import { FRAME_BRIDGE_SCRIPT } from "./plugins/frameScript";
import {
  DEV_USER_DATA_FOLDER,
  RELEASE_USER_DATA_FOLDER,
  USER_DATA_FOLDERS,
} from "./userDataFolders";
import { WORK_UPDATE_ORDER } from "./workUpdate";

/**
 * Code names in every spelling the app has had (docs/connection.md, "Three
 * spellings"): the captain asked for the name Miko Crew everywhere and for
 * computers on older versions to keep connecting, so this build writes Miko
 * Crew's and reads Infinitary's and Firstmate 3000's.
 */
describe("code names in three spellings", () => {
  it("reads a channel in any spelling as this build's, and writes it in the one asked", () => {
    expect(ownChannel("fm:cards:reply")).toBe("miko:cards:reply");
    expect(ownChannel("inf:cards:reply")).toBe("miko:cards:reply");
    expect(ownChannel("miko:cards:reply")).toBe("miko:cards:reply");
    expect(channelIn("fm:cards", "inf")).toBe("inf:cards");
    expect(channelIn("miko:cards", "inf")).toBe("inf:cards");
    expect(channelIn("miko:cards", "fm")).toBe("fm:cards");
    // A name in no spelling it knows is left for the contract to refuse.
    expect(ownChannel("other:cards")).toBe("other:cards");
  });

  it("keeps the update order's one name whichever spelling a side writes", () => {
    expect(channelIn(WORK_UPDATE_ORDER, "miko")).toBe("fm:firstmate:update");
    expect(ownChannel(WORK_UPDATE_ORDER)).toBe("fm:firstmate:update");
    // Another spelling of it is not that order.
    expect(ownChannel("inf:firstmate:update")).toBe("inf:firstmate:update");
  });

  // A hook a person or an organization saved before a rename must still guard the calls it named.
  it("reads an app tool by each older name the rule writes, newest first", () => {
    const report = "mcp__mikocrew__report";
    const older = "mcp__infinitary__report";
    expect(appToolNamesFor("mcp__infinitary__report|Bash", report)).toEqual([older]);
    expect(appToolNamesFor("mcp__(infinitary|github)__.*", report)).toEqual([older]);
    expect(appToolNamesFor("mcp__firstmate__.*", report)).toEqual(["mcp__firstmate__report"]);
    expect(appToolNamesFor("mcp__infinitary__report|mcp__mikocrew__tasks", report)).toEqual([
      report,
      older,
    ]);
    // A rule that names no server is read by every name, and a tool that is not the app's by its own.
    expect(appToolNamesFor("mcp__.*__report", report)).toEqual([
      report,
      older,
      "mcp__firstmate__report",
    ]);
    expect(appToolNamesFor("mcp__infinitary__report|Bash", "Bash")).toEqual(["Bash"]);
  });

  // A computer on an older version serves the tools under the older name alone.
  it("names the app's tools in served instructions as an older computer serves them", () => {
    expect(
      appToolsNamedIn(
        "Aboard Miko Crew, call it as mcp__mikocrew__<name>, from the app's tool server named mikocrew.",
        "inf",
      ),
    ).toBe(
      "Aboard Miko Crew, call it as mcp__infinitary__<name>, from the app's tool server named infinitary.",
    );
  });

  it("writes a side the newest spelling it reads, never one it does not", () => {
    expect(spellingFor(["fm", "inf", "miko"])).toBe("miko");
    // Infinitary's last version reads two.
    expect(spellingFor(["fm", "inf"])).toBe("inf");
    expect(spellingFor(["fm"])).toBe("fm");
    // A side from before the first rename says nothing, and reads only the first.
    expect(spellingFor(undefined)).toBe("fm");
    expect(spellingFor(["fm", "inf", "miko"], "fm")).toBe("fm");
    expect(readSpellings(["miko", "later", "fm"])).toEqual(["miko", "fm"]);
    expect(readSpellings(undefined)).toBeUndefined();
  });

  it("reads a card hook and a stylesheet class in any spelling, the newest first", () => {
    for (const spelling of ["miko", "inf", "fm"]) {
      expect(hasHook({ [`data-${spelling}-write-in`]: "" }, "write-in"), spelling).toBe(true);
      expect(hasHookClass(`wide ${spelling}-pictures`, "pictures"), spelling).toBe(true);
    }
    expect(hasHook({ "data-write-in": "" }, "write-in")).toBe(false);
    expect(hasHookClass("pictures", "pictures")).toBe(false);
    const both = { "data-fm-demo": "a.mp4", "data-inf-demo": "b.mp4", "data-miko-demo": "c.mp4" };
    expect(hookValue(both, "demo")).toBe("c.mp4");
    expect(hookValue({ "data-inf-demo": "b.mp4", "data-fm-demo": "a.mp4" }, "demo")).toBe("b.mp4");
    expect(hookSelector("action")).toBe("[data-miko-action],[data-inf-action],[data-fm-action]");
  });

  // Intent: INA-805, 1 January 2027: a later bridge call missing from the list stayed in the new spelling
  // for an older window, whose script then failed.
  it("writes every call the bridge offers in an older window's spelling", () => {
    const offered = /\n {2}var fm = \{\n([\s\S]*?)\n {2}\};\n/.exec(FRAME_BRIDGE_SCRIPT)?.[1] ?? "";
    const calls = [...offered.matchAll(/^ {4}(?:get )?([a-zA-Z]+)(?:\(\) \{|:)/gm)].map(
      ([, name]) => name,
    );
    expect(calls).toContain("bytes");
    expect(
      calls.filter(
        (name) => name !== "version" && cardMarkupIn(`miko.${name}`, "inf") !== `inf.${name}`,
      ),
    ).toEqual([]);
  });

  // A window on Infinitary knows only its own hooks: a card in newer ones would draw unstyled and take no press.
  it("writes a card's body for an older window, its words and a project's own names untouched", () => {
    const body = `<fieldset data-miko-options-only><p class="miko-muted wide">miko-worker-2 runs miko-crew.</p>
<button data-miko-action="go">Go</button></fieldset>
<script>document.querySelector("[data-miko-action]").onclick = () => miko.action("go");</script>
<a href="https://github.com/doitdigital0495/miko-crew">miko-crew</a>`;
    expect(cardMarkupIn(body, "inf")).toBe(
      `<fieldset data-inf-options-only><p class="inf-muted wide">miko-worker-2 runs miko-crew.</p>
<button data-inf-action="go">Go</button></fieldset>
<script>document.querySelector("[data-inf-action]").onclick = () => inf.action("go");</script>
<a href="https://github.com/doitdigital0495/miko-crew">miko-crew</a>`,
    );
    expect(cardMarkupIn(body, "miko")).toBe(body);
    const saved = '<button data-inf-action="go">Go</button>';
    expect(cardMarkupIn(saved, "inf")).toBe(saved);
  });

  it("names a panel's host module as this build does", () => {
    for (const scope of ["@firstmate", "@infinitary", "@mikocrew"]) {
      expect(ownHostModule(`${scope}/ui`)).toBe("@mikocrew/ui");
      expect(ownHostModule(`${scope}/contracts`)).toBe("@mikocrew/contracts");
    }
    expect(ownHostModule("react")).toBe("react");
  });

  it("names each app's background work by its bundle id, and its own label first", () => {
    expect(workLabelOf("fm", "release")).toBe("com.kunchenguid.firstmate3000.work");
    expect(workLabelOf("fm", "dev")).toBe("com.kunchenguid.firstmate3000.dev.work");
    expect(workLabelOf("inf", "release")).toBe("com.getinfinitary.infinitary.work");
    expect(workLabelOf("inf", "dev")).toBe("com.getinfinitary.infinitary.dev.work");
    // An installed copy's identity is still Infinitary's: its own label first.
    expect(workLabels("release")).toEqual([
      "com.getinfinitary.infinitary.work",
      "com.kunchenguid.firstmate3000.work",
    ]);
    expect(spellingOfMacApp("Infinitary.app", "release")).toBe("inf");
    expect(spellingOfMacApp("Firstmate 3000 Dev.app", "dev")).toBe("fm");
    expect(spellingOfMacApp("Infinitary.app", "dev")).toBeUndefined();
    expect(spellingOfMacApp("Other.app", "release")).toBeUndefined();
  });

  // The app's folders keep their names until its saved work moves with them; the
  // folder module also writes them out for plain-Node scripts.
  it("opens its own identity's folders", () => {
    expect(OWN_IDENTITY).toBe("inf");
    expect(USER_DATA_FOLDERS[OWN_IDENTITY]).toEqual({
      release: RELEASE_USER_DATA_FOLDER,
      dev: DEV_USER_DATA_FOLDER,
    });
  });
});
