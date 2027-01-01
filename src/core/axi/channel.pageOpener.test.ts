import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BIN_DIR, channelFixture } from "../../../tests/helpers/axiChannelFixture";
import { bundleAxiProcess } from "../../../tests/helpers/axiProcessBundle";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { withTaskShell } from "../hostEnv";
import { forkChildProcess } from "../sql/forkChildProcess";
import { AxiChannel, type TaskShell } from "./channel";

/**
 * The task channel for real: the shell launcher in `resources/axi-bin`,
 * run by `sh` with the system's curl, reaching the app's socket with the
 * key its task's file holds; the command process bundled as the app
 * bundles it and forked with Node; and a stand-in for the task's browser,
 * so what reaches a browser - and what never does - is read off its calls.
 */

const fixture = channelFixture(bundleAxiProcess);

const { channels, openChannel } = fixture;

// Intent: INF-20217, the captain's pick on INF-21776, "Open no page, and tell
// the crewmate so": on Linux, while the app works in the background on a
// display nobody sees (INF-20169 saw `xdg-open` from a crewmate's command start
// the person's browser there), a crewmate's command opens no page, starts no
// browser, and is told why and where to go instead.
describe("a crewmate's page opener on the app's hidden display", () => {
  const ADDRESS = "https://github.com/login/device";
  /** A stand-in for the system's own openers, later on the search path, that notes each start. */
  function systemOpeners(): { dir: string; started: string } {
    const dir = scratchDir("miko-crew-no-page-system-");
    const started = join(dir, "started");
    for (const name of ["xdg-open", "sensible-browser", "gio"]) {
      writeFileSync(join(dir, name), `#!/bin/sh\necho "${name} $*" >> '${started}'\n`, {
        mode: 0o755,
      });
    }
    return { dir, started };
  }
  function run(granted: TaskShell, system: string, command: string) {
    const env = withTaskShell(
      { PATH: `${system}:/usr/bin:/bin`, HOME: process.env.HOME ?? "/" },
      granted,
    );
    return spawnSync("/bin/sh", ["-c", command], { env, encoding: "utf8" });
  }
  async function grantOn(platform: NodeJS.Platform, ownDisplay: boolean): Promise<TaskShell> {
    const channel = await AxiChannel.open({
      spawner: forkChildProcess(fixture.entry),
      binDir: BIN_DIR,
      version: "9.9.9-test",
      keysDir: join(scratchDir("miko-crew-no-page-"), "task-channel"),
      platform,
      ownDisplay: () => ownDisplay,
    });
    channels.push(channel);
    return channel.grant("page-task", {});
  }

  it.each([
    ["xdg-open", `xdg-open ${ADDRESS}`],
    ["sensible-browser", `sensible-browser ${ADDRESS}`],
    ["gio", `gio open ${ADDRESS}`],
    ["xdg-open", `"$BROWSER" ${ADDRESS}`],
  ])("%s opens nothing and tells the crewmate why (%s)", async (name, command) => {
    const system = systemOpeners();
    const ran = run(await grantOn("linux", true), system.dir, command);
    expect(ran.status).toBe(1);
    expect(ran.stderr).toContain(
      `No page opened. Miko Crew runs this command in the background, on a display nobody sees, so ${name} starts no browser there or on the person's desktop.`,
    );
    expect(ran.stderr).toContain(`Page: ${ADDRESS}`);
    expect(ran.stderr).toContain("open it in your task's own browser (infinitary-browser-axi)");
    expect(ran.stderr).toContain("ask them on a card");
    expect(existsSync(system.started)).toBe(false);
  });

  it("leaves gio's other commands to the system's gio", async () => {
    const system = systemOpeners();
    const ran = run(await grantOn("linux", true), system.dir, "gio info /tmp");
    expect(ran.status).toBe(0);
    expect(readFileSync(system.started, "utf8")).toBe("gio info /tmp\n");
  });

  it.each([
    ["linux", false],
    ["darwin", true],
  ] as const)(
    "leaves the system's opener on %s with a display of its own: %s",
    async (platform, own) => {
      const system = systemOpeners();
      const granted = await grantOn(platform, own);
      expect(granted.env.BROWSER).toBeUndefined();
      const ran = run(granted, system.dir, `xdg-open ${ADDRESS}`);
      expect(ran.status).toBe(0);
      expect(readFileSync(system.started, "utf8")).toBe(`xdg-open ${ADDRESS}\n`);
    },
  );
});
