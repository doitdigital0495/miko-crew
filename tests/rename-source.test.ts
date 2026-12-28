import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkSource, renamePath, renameSource, renameText } from "../scripts/rename-source.ts";
import { hostEnv } from "../src/core/hostEnv";
import { scratchDir } from "./helpers/scratchDirs";

/**
 * The rename script (docs/fork-brand.md, "The rename script"). The captain
 * asked for the name Miko Crew everywhere, and to keep taking upstream's
 * weekly changes, so each upstream change is renamed by this script before
 * it is merged. The sentences below are upstream's own.
 */
const renamed = (text: string, path = "src/shared/i18n/messages/en/app.ts") =>
  renameText(text, path);

describe("the words the script writes", () => {
  it("writes a for an before the name in English", () => {
    expect(renamed("Open an Infinitary window")).toBe("Open a Miko Crew window");
  });

  it("keeps the German an, which means to, in every place a German text is kept", () => {
    for (const path of [
      "src/shared/i18n/messages/de/secrets.json",
      "android/app/src/main/res/values-de/strings.xml",
      "ios/MikoCrew/MikoCrewApp/de.lproj/Localizable.strings",
      "docs-site/src/content/docs/de/index.md",
      "docs-site/words/de.json",
      "packaging/play-store/listings/de-DE/full-description.txt",
    ])
      expect(renamed("{secrets} an Infinitary geben?", path), path).toBe(
        "{secrets} an Miko Crew geben?",
      );
  });

  it("drops the French elisions the name does not take, however the apostrophe is written", () => {
    expect(renamed("la version d’Infinitary")).toBe("la version de Miko Crew");
    expect(renamed("ouvrir l\\'Infinitary")).toBe("ouvrir le Miko Crew");
    expect(renamed("un lien à l’Infinitary qui s’y exécute")).toBe(
      "un lien au Miko Crew qui s’y exécute",
    );
    expect(renamed("à condition qu\\u2019Infinitary")).toBe("à condition que Miko Crew");
  });

  it("joins the name into German compounds and gives it the German plural", () => {
    expect(renamed("die Infinitary-Version und beide Infinitarys")).toBe(
      "die Miko-Crew-Version und beide Miko Crews",
    );
  });

  it("keeps Korean and Japanese particles on the name", () => {
    expect(renamed("Infinitary를 업데이트")).toBe("Miko Crew를 업데이트");
    expect(renamed("からInfinitaryを起動")).toBe("からMiko Crewを起動");
  });

  it("names the project where the words name the maker", () => {
    expect(renamed("Report it to Infinitary’s maker.")).toBe("Report it to the Miko Crew project.");
  });

  // The build-time swap this script replaced skipped an Android line with an escaped apostrophe.
  it("renames an Android line with an escaped apostrophe", () => {
    expect(
      renamed(
        '<string name="phoneUpdate">Your computer\\\'s Infinitary is older</string>',
        "android/app/src/main/res/values/strings.xml",
      ),
    ).toBe('<string name="phoneUpdate">Your computer\\\'s Miko Crew is older</string>');
  });
});

describe("the code names the script writes", () => {
  it("gives each place the form it can hold", () => {
    expect(renamed("export function openInfinitaryWindow() {}")).toBe(
      "export function openMikoCrewWindow() {}",
    );
    expect(renamed("expect(line).toMatch(/Infinitary's own/);")).toBe(
      "expect(line).toMatch(/Miko Crew's own/);",
    );
    expect(renamed('"op://Infinitary Staging/Metrics/api_key"')).toBe(
      '"op://Miko Crew Staging/Metrics/api_key"',
    );
    expect(renamed("window.infinitary.cards.list()")).toBe("window.mikocrew.cards.list()");
    expect(renamed('import { Button } from "@infinitary/ui";')).toBe(
      'import { Button } from "@mikocrew/ui";',
    );
    expect(renamePath("ios/Infinitary/InfinitaryApp/Join.swift")).toBe(
      "ios/MikoCrew/MikoCrewApp/Join.swift",
    );
  });

  // The installed Mac app keeps its program names until its own move; the phone app's are its target's.
  it("keeps the Mac app's program names and gives the phone app's its target's", () => {
    const mac = 'join(app, "Contents/Frameworks/Infinitary Helper (Renderer).app")';
    expect(renamed(mac, "tests/release-sign.test.ts")).toBe(mac);
    const zip = "/^Infinitary-(.+)-universal\\.zip$/";
    expect(renamed(zip, "scripts/installer-feed-server.mjs")).toBe(zip);
    expect(
      renamed("Df Infinitary[6999:81f3] [com.apple.WebKit:Process]", "tests/phone.test.ts"),
    ).toBe("Df MikoCrew[6999:81f3] [com.apple.WebKit:Process]");
  });

  // The first run of the script broke each of these places by writing the name with its space.
  it("writes the joined form where a space cannot stand, and an escaped one in an address", () => {
    const places: [string, string, string][] = [
      ["@testable import Infinitary\n", "@testable import MikoCrew\n", "ios/a/b.swift"],
      // The Android build refuses a resource name with a space in it.
      [
        '<style name="Theme.Infinitary.Panel">',
        '<style name="Theme.MikoCrew.Panel">',
        "android/app/src/main/res/values/themes.xml",
      ],
      [
        "`Infinitary/<version>` as its User-Agent",
        "`MikoCrew/<version>` as its User-Agent",
        "docs/a.md",
      ],
      ["toMatch(/^Infinitary\\/\\S+$/)", "toMatch(/^MikoCrew\\/\\S+$/)", "tests/a.test.ts"],
      [
        "/(Infinitary|runningboardd)\\[(\\d+)/",
        "/(MikoCrew|runningboardd)\\[(\\d+)/",
        "tests/a.test.ts",
      ],
      ["{Infinitary: 'app'}", "{MikoCrew: 'app'}", "tests/a.test.ts"],
      [
        "mailto:a@b.co?subject=Infinitary%20request",
        "mailto:a@b.co?subject=Miko%20Crew%20request",
        "docs-site/a.md",
      ],
      [
        "tokens/new?scopes=api&description=Infinitary`",
        "tokens/new?scopes=api&description=Miko%20Crew`",
        "src/a.ts",
      ],
      [
        '"$archive/Products/Applications/Infinitary.app"',
        '"$archive/Products/Applications/MikoCrew.app"',
        "scripts/release-phone.sh",
      ],
    ];
    for (const [old, now, path] of places) expect(renamed(old, path)).toBe(now);
  });

  it("moves the short spelling in a channel, a hook, a class, a bridge call and a branch", () => {
    expect(renamed('invoke("inf:cards:list")')).toBe('invoke("miko:cards:list")');
    expect(renamed('<button data-inf-action="go" class="inf-mono">')).toBe(
      '<button data-miko-action="go" class="miko-mono">',
    );
    expect(renamed('inf.action("go")')).toBe('miko.action("go")');
    expect(renamed("a branch such as inf/fix-the-footer")).toBe(
      "a branch such as miko/fix-the-footer",
    );
    expect(renamed("commits?branch=inf%2Ffix-the-footer")).toBe(
      "commits?branch=miko%2Ffix-the-footer",
    );
  });

  it("moves the window's API where a type or a stand-in names it", () => {
    expect(renamed('ReturnType<Window["infinitary"]["devices"]["followAdded"]>')).toBe(
      'ReturnType<Window["mikocrew"]["devices"]["followAdded"]>',
    );
    expect(renamed("bridge.infinitary = before;")).toBe("bridge.mikocrew = before;");
    expect(renamed("(window as { inf: FrameBridgeApi }).inf")).toBe(
      "(window as { miko: FrameBridgeApi }).miko",
    );
  });

  it("leaves a record's key, and the letters inside another word", () => {
    for (const kept of ["INF-1234", "info: ready", "Number.isFinite(inf)"])
      expect(renamed(kept)).toBe(kept);
  });
});

describe("what keeps the old name", () => {
  // The app id, folders, package, program, commands and secret labels move later, with what an
  // installed copy already holds; the license and its owner never do (the captain's approved plan).
  it("leaves what an installed copy, a system or the license holds", () => {
    for (const kept of [
      "Infinitary Labs, Inc.",
      "appId: com.getinfinitary.infinitary",
      "Infinitary.exe",
      "/opt/infinitary/infinitary",
      "%APPDATA%\\Infinitary\\data",
      "infinitary-browser-axi",
      "process.env.INFINITARY_HOME",
      "infinitary://join?key=1",
      "refs/infinitary/kept/1",
    ])
      expect(renamed(kept), kept).toBe(kept);
  });

  it("keeps the names of a card's form fields, which an older window sends", () => {
    expect(renamed('<input name="inf-allow-task">')).toBe('<input name="inf-allow-task">');
  });
});

describe("a whole checkout", () => {
  function checkout(files: Record<string, string>): string {
    const root = scratchDir("rename-source-");
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    execFileSync("git", ["init", "-q"], { cwd: root, env: hostEnv() });
    return root;
  }
  const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

  it("renames files and their words once, and finds nothing the second time", () => {
    const root = checkout({
      "docs/infinitary-status.md": "# Infinitary\n",
      "src/infinitaryWords.ts": "export const infinitaryWords = 'Open Infinitary';\n",
      LICENSE: "Copyright (c) 2026 Infinitary Labs, Inc.\n",
    });
    expect(checkSource(root)).not.toEqual([]);
    expect(renameSource(root)).toEqual({ changed: 2, moved: 2 });
    expect(readFileSync(join(root, "src/mikoCrewWords.ts"), "utf8")).toBe(
      "export const mikoCrewWords = 'Open Miko Crew';\n",
    );
    expect(readFileSync(join(root, "LICENSE"), "utf8")).toContain("Infinitary Labs, Inc.");
    expect(checkSource(root)).toEqual([]);
    expect(renameSource(root)).toEqual({ changed: 0, moved: 0 });
  });

  it("gives a reworded dependency patch its new hash in the lockfile, which an install checks", () => {
    const patch = "+// Infinitary: holds each mock weakly.\n";
    const other = "a".repeat(64);
    const root = checkout({
      "patches/spy@1.0.0.patch": patch,
      "pnpm-lock.yaml": `patchedDependencies:\n  spy@1.0.0: ${sha256(patch)}\n  other@1.0.0: ${other}\nsnapshots:\n  spy@1.0.0(patch_hash=${sha256(patch)}): {}\n`,
    });
    renameSource(root);
    const now = sha256("+// Miko Crew: holds each mock weakly.\n");
    expect(readFileSync(join(root, "pnpm-lock.yaml"), "utf8")).toBe(
      `patchedDependencies:\n  spy@1.0.0: ${now}\n  other@1.0.0: ${other}\nsnapshots:\n  spy@1.0.0(patch_hash=${now}): {}\n`,
    );
  });

  it("gives a translated page the fingerprint of each renamed English part it was written from", () => {
    const part = (text: string) => sha256(text).slice(0, 16);
    const page = (start: string, use: string) =>
      `---\nsource:\n  start:\n    "${start}"\n  "#use":\n    "${use}"\n---\nOuvrez l'app.\n`;
    const root = checkout({
      "docs-site/src/content/docs/start.md": "Hello.\n## Use\nOpen Infinitary.\n",
      "docs-site/src/content/docs/fr/start.md": page(
        part("Hello."),
        part("## Use\nOpen Infinitary.\n"),
      ),
      // Written from an older English part, so it still reads as behind.
      "docs-site/src/content/docs/de/start.md": page(part("Hello."), part("## Use\nStart it.\n")),
    });
    renameSource(root);
    const read = (path: string) =>
      readFileSync(join(root, "docs-site/src/content/docs", path), "utf8");
    expect(read("fr/start.md")).toBe(page(part("Hello."), part("## Use\nOpen Miko Crew.\n")));
    expect(read("de/start.md")).toBe(page(part("Hello."), part("## Use\nStart it.\n")));
  });

  // A published release lists its notes by id and is pinned by its hash, which upstream's next release repeats.
  it("rewords a release note but keeps its id, its file's name and the published manifests", () => {
    const note = "release-notes/changes/infinitary-run.json";
    const manifest = "release-notes/releases/0.8.3.json";
    const root = checkout({
      [note]: '{\n  "id": "infinitary-run",\n  "title": "Meet Infinitary"\n}\n',
      [manifest]: '{ "entryIds": ["restart-infinitary-on-a-computer"] }\n',
    });

    renameSource(root);

    expect(readFileSync(join(root, note), "utf8")).toBe(
      '{\n  "id": "infinitary-run",\n  "title": "Meet Miko Crew"\n}\n',
    );
    expect(readFileSync(join(root, manifest), "utf8")).toBe(
      '{ "entryIds": ["restart-infinitary-on-a-computer"] }\n',
    );
    expect(checkSource(root)).toEqual([]);
  });

  it("refuses the shown name where a space cannot stand, whoever wrote it", () => {
    const root = checkout({
      "ios/Tests/Cards.swift": "import XCTest\n@testable import Miko Crew\n",
      "docs/start.md":
        "[Write](mailto:a@b.co?subject=Miko Crew%20request) to a Miko Crew: its people read it.\n",
      "res/themes.xml": '<style name="Theme.Miko Crew">\n',
    });
    expect(checkSource(root).map(({ path, line }) => `${path}:${line}`)).toEqual([
      "docs/start.md:1",
      "ios/Tests/Cards.swift:2",
      "res/themes.xml:1",
    ]);
  });

  // The journey chooser read the window's two older names, and saw no journey that calls window.mikocrew.
  it("refuses a pattern that reads the older code names and not this app's", () => {
    const root = checkout({
      "scripts/reads.ts":
        "const calls = /window\\.(?:infinitary|firstmate)\\./;\nconst refs = /(?:miko|inf|fm)\\//;\n",
    });
    expect(checkSource(root).map(({ path, line }) => `${path}:${line}`)).toEqual([
      "scripts/reads.ts:1",
    ]);
  });

  // README.md and NOTICE name Infinitary on purpose, and named three folders the rename moved.
  it("writes a moved path anew in a file it leaves alone otherwise", () => {
    const root = checkout({
      ".claude/skills/infinitary-design/logo.svg": "<svg/>\n",
      "README.md":
        "![](.claude/skills/infinitary-design/logo.svg) Based on Infinitary, by infinitary-labs/infinitary-apps.\n",
    });
    renameSource(root);
    expect(readFileSync(join(root, "README.md"), "utf8")).toBe(
      "![](.claude/skills/miko-crew-design/logo.svg) Based on Infinitary, by infinitary-labs/infinitary-apps.\n",
    );
    writeFileSync(join(root, "README.md"), "Read .claude/skills/infinitary-design/logo.svg.\n");
    expect(checkSource(root).map(({ path, line }) => `${path}:${line}`)).toEqual(["README.md:1"]);
  });

  it("reports a lowercase name no rule knows, and leaves it", () => {
    const root = checkout({ "src/salt.ts": 'const LABEL = "my_infinitary_label";\n' });
    renameSource(root);
    expect(readFileSync(join(root, "src/salt.ts"), "utf8")).toContain("my_infinitary_label");
    expect(checkSource(root).map(({ path, unknown }) => ({ path, unknown }))).toEqual([
      { path: "src/salt.ts", unknown: true },
    ]);
  });
});
