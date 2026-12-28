import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { isMainModule, namesInPackage } from "../scripts/packed-names.ts";
import { hostEnv } from "../src/core/hostEnv";
import { scratchDir } from "./helpers/scratchDirs";

/**
 * The packed check (docs/fork-brand.md, "The packed check"). The captain
 * asked that the old name is nowhere anymore, and the audit found it in
 * places the earlier check never read: a package's control data, a Windows
 * file's version details, the source the app carries and the phone app.
 */
const refused = (target: string) =>
  namesInPackage(target)
    .filter((name) => !name.kept)
    .map(({ file, context }) => `${file}: ${context.trim()}`);

function folder(files: Record<string, string | Buffer>): string {
  const root = join(scratchDir("packed-names-test-"), "app");
  for (const [path, bytes] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), bytes);
  }
  return root;
}

/** An asar archive of one file, in the layout electron-builder writes. */
function asar(path: string, text: string): Buffer {
  const body = Buffer.from(text);
  const tree = path
    .split("/")
    .reduceRight<object>((child, name) => ({ files: { [name]: child } }), {
      size: body.length,
      offset: "0",
    });
  const json = Buffer.from(JSON.stringify(tree));
  const padded = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4)]);
  const header = Buffer.alloc(16);
  header.writeUInt32LE(4, 0);
  header.writeUInt32LE(8 + padded.length, 4);
  header.writeUInt32LE(4 + padded.length, 8);
  header.writeUInt32LE(json.length, 12);
  return Buffer.concat([header, padded, body]);
}

describe("an unpacked app", () => {
  it("reads inside app.asar, with the build's escaped letters read as written", () => {
    const app = folder({
      "resources/app.asar": asar("out/main.js", "const a = 'la version d\\u2019Infinitary';"),
    });
    expect(refused(app)).toEqual([
      "app/resources/app.asar/out/main.js: const a = 'la version d’Infinitary';",
    ]);
  });

  it("reads the source the app carries for its first mate by that source's own rules", () => {
    const app = folder({
      "resources/self-source/docs/run.md": "Infinitary runs on Linux.\n",
      "resources/self-source/NOTICE": "Based on Infinitary.\n",
    });
    expect(refused(app)).toEqual([
      "app/resources/self-source/docs/run.md: Infinitary runs on Linux.",
    ]);
  });

  // Lines the Linux package build wrote, which its old-name check refused.
  it("allows the policy folder and credential name as the build writes them, only in their own chunks", () => {
    const folderLine = 'const n=I.join(ke,"Infinitary"),s=t.ProgramData;';
    const app = folder({
      "out/main/chunks/readPolicy-CTu3yNI1.js": folderLine,
      "out/main/chunks/nativeSecrets-BnsXzlmS.js": 'TargetAlias:null,UserName:"Infinitary"}',
      "out/main/chunks/other-BnsXzlmS.js": folderLine,
    });
    expect(refused(app)).toEqual([`app/out/main/chunks/other-BnsXzlmS.js: ${folderLine}`]);
  });

  it("allows the license files and the names an installed copy holds", () => {
    expect(
      refused(
        folder({
          "resources/licenses/Infinitary-LICENSE.txt": "Copyright (c) Infinitary Labs, Inc.\n",
          "resources/app.txt": "com.getinfinitary.infinitary in /opt/infinitary/infinitary\n",
        }),
      ),
    ).toEqual([]);
  });
});

it("reads a Windows program's version details, which are two bytes a letter", () => {
  const details = Buffer.concat([
    Buffer.from("MZ\0\0"),
    Buffer.from("FileDescription\0Infinitary\0\0ProductName\0Miko Crew\0", "utf16le"),
  ]);
  const file = join(folder({ "setup.exe": details }), "setup.exe");
  expect(refused(file)).toEqual(["setup.exe: Infinitary"]);
});

// A release build's catalog lists every published note, which a pull request's build does not.
it("allows the published note ids and picture names in the packed release notes, and only those", () => {
  const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
  const released: string[] = readdirSync("release-notes/releases").flatMap(
    (file) => read(join("release-notes/releases", file)).entryIds,
  );
  const unreleased: string[] = readdirSync("release-notes/changes").flatMap(
    (file) =>
      read(join("release-notes/changes", file)).entries?.map((entry: { id: string }) => entry.id) ??
      [],
  );
  const pictures = readdirSync("release-notes/pictures");
  const published = [...new Set([...released, ...unreleased, ...pictures])].filter((name) =>
    name.includes("infinitary"),
  );
  expect(published).toContain("reset-infinitary");
  const catalog = (names: string[]) =>
    folder({ "resources/release-notes.json": JSON.stringify(names) });
  expect(refused(catalog(published))).toEqual([]);

  expect(
    refused(catalog(["reset-infinitary-again", "reset-infinitary.jpg", "Reset Infinitary"])),
  ).toHaveLength(3);
  expect(
    refused(folder({ "resources/other.json": JSON.stringify(["reset-infinitary"]) })),
  ).toHaveLength(1);
});

// Both from a Windows package built from this source, which the check refused.
it("allows a Windows program its own file name as its internal name, and in no other detail", () => {
  const details = (field: string) =>
    Buffer.concat([Buffer.from("MZ\0\0"), Buffer.from(`${field}\0\0Infinitary\0`, "utf16le")]);
  const app = folder({
    "Infinitary.exe": details("InternalName"),
    "Other.exe": details("ProductName"),
  });
  expect(refused(app)).toEqual(["app/Other.exe: Infinitary"]);
});

it("reads the network helper's version line where Go stores another constant against it", () => {
  const line = Buffer.from(
    "MZ\0\0internal error: remaining<1infinitary-tailscale 1.106.4logic error\0",
  );
  const app = folder({ "tailscale/infinitary-tailscale.exe": line, "other.exe": line });
  expect(refused(app)).toEqual([expect.stringMatching(/^app\/other\.exe: /)]);
});

// The Android release app's own code holds such a line of class names, which the check refused.
it("reads a long line in a program to its ends, so no name on it is cut in two", () => {
  const line = `(${"Lcom/getinfinitary/kit/PhoneSession;".repeat(40)})V`;
  const app = folder({
    "classes.dex": Buffer.from(`dex\0${line}\0`),
    "other.dex": Buffer.from(`dex\0${line} in Infinitary\0`),
  });
  expect(refused(app)).toEqual([expect.stringMatching(/^app\/other\.dex: .* in Infinitary$/)]);
});

// dpkg-deb is on Debian and Ubuntu, where the packages are built and checked.
it.runIf(process.platform === "linux")("reads a .deb's control data and install scripts", () => {
  const root = folder({
    "DEBIAN/control":
      "Package: infinitary\nVersion: 1.0.0\nArchitecture: all\nMaintainer: Miko Crew <a@b.c>\nDescription: Infinitary runs a crew of agents\n",
    "DEBIAN/postinst": "#!/bin/sh\necho 'Infinitary is installed'\n",
  });
  chmodSync(join(root, "DEBIAN/postinst"), 0o755);
  const deb = join(dirname(root), "app.deb");
  execFileSync("dpkg-deb", ["--root-owner-group", "-b", root, deb], { env: hostEnv() });
  expect(refused(deb).sort()).toEqual([
    expect.stringMatching(/^app\.deb\/DEBIAN\/control: .*Description: Infinitary runs a crew/),
    expect.stringMatching(/^app\.deb\/DEBIAN\/postinst: .*'Infinitary is installed'/),
  ]);
});

it("starts as the program on a Windows path as well as a POSIX one", () => {
  const url = "file:///D:/a/app/scripts/packed-names.ts";
  expect(isMainModule("D:\\a\\app\\scripts\\packed-names.ts", url, true)).toBe(true);
  expect(
    isMainModule("/work/scripts/packed-names.ts", "file:///work/scripts/packed-names.ts", false),
  ).toBe(true);
  expect(
    isMainModule("/work/scripts/other.ts", "file:///work/scripts/packed-names.ts", false),
  ).toBe(false);
});

/**
 * The build jobs that ship a package read it before anything is published,
 * so a job left out would ship an old name on that system alone.
 */
it.each([
  ["linux-packages.yml", "build", "dist/linux-unpacked dist/*.deb"],
  ["linux-packages.yml", "build-arm64", "dist/linux-arm64-unpacked dist/*.deb"],
  ["windows.yml", "build", "dist/win-unpacked"],
  ["fork-release.yml", "android", "app-release.apk"],
])("%s's %s job reads %s", (file, job, target) => {
  const workflow = readFileSync(join(process.cwd(), ".github/workflows", file), "utf8");
  const jobs = workflow.split(/^ {2}(?=[a-z0-9-]+:\n)/m);
  const steps = jobs.find((text) => text.startsWith(`${job}:\n`)) ?? "";
  const line = steps.split("\n").find((each) => /^\s*(run: )?node \S*packed-names\.ts /.test(each));
  expect(line).toContain(target);
});
