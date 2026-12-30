import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { hostEnv } from "../src/core/hostEnv";
import { scratchDir } from "./helpers/scratchDirs";

/**
 * The captain's pick on the size warning: "Stop warning about files that are
 * already long in upstream", with a list each sync refreshes by a command. The
 * scripts run as programs on a checkout with no install, as a sync and the
 * workflow run them.
 */
describe("the files already long upstream", () => {
  function project() {
    const root = scratchDir("upstream-long-files-");
    const run = (program: string, ...args: string[]) =>
      execFileSync(program, args, { cwd: root, env: hostEnv(), encoding: "utf8", stdio: "pipe" });
    const git = (...args: string[]) => run("git", ...args).trim();
    const write = (path: string, lines: number) => {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), "x\n".repeat(lines));
    };
    const commit = (subject: string) => {
      git("add", "--all");
      git("commit", "--quiet", "-m", subject);
      return git("rev-parse", "HEAD");
    };
    git("init", "--quiet", "--initial-branch=main");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@localhost");
    return { root, run, git, write, commit };
  }

  const SCRIPTS = [
    "file-sizes.ts",
    "github-errors.ts",
    "name-rules.ts",
    "page-parts.ts",
    "rename-source.ts",
    "upstream-long-files.ts",
  ];

  it("are left out of the warning, until upstream splits them", () => {
    const { root, run, git, write, commit } = project();
    write("ios/Infinitary/Session.swift", 1790);
    write("src/wakes.ts", 1775);
    write("src/grown.ts", 1774);
    write("src/upstreamOnly.ts", 1900);
    write("docs/long.md", 1900);
    const synced = commit("upstream");
    write("src/wakes.ts", 900);
    const later = commit("upstream splits a file");

    git("checkout", "--quiet", "-b", "fork", synced);
    git("rm", "--quiet", "src/upstreamOnly.ts");
    mkdirSync(join(root, "ios/MikoCrew"), { recursive: true });
    git("mv", "ios/Infinitary/Session.swift", "ios/MikoCrew/Session.swift");
    write("src/grown.ts", 1800);
    mkdirSync(join(root, "scripts"));
    for (const script of SCRIPTS)
      copyFileSync(join(import.meta.dirname, "../scripts", script), join(root, "scripts", script));
    commit("fork");
    const refresh = (upstream: string) => {
      run("node", "scripts/upstream-long-files.ts", upstream);
      return JSON.parse(readFileSync(join(root, "scripts/upstream-long-files.json"), "utf8"));
    };
    const splits = () =>
      run("node", "scripts/file-sizes.ts", "--splits").split("\n").filter(Boolean);

    expect(refresh(synced)).toEqual(["ios/MikoCrew/Session.swift", "src/wakes.ts"]);
    write("src/wakes.ts", 1801);
    expect(splits()).toEqual(["src/grown.ts"]);
    expect(() => run("node", "scripts/file-sizes.ts", "--warn")).toThrow(/src\/grown\.ts: 1800/);
    // The headroom reads no list: a listed file may still not grow past the line.
    expect(() => run("node", "scripts/file-sizes.ts", "--headroom", "--base", "HEAD")).toThrow(
      /src\/wakes\.ts: 1775 lines at the change's base, 1801 now/,
    );
    write("src/grown.ts", 1700);
    expect(run("node", "scripts/file-sizes.ts", "--warn")).toBe("");

    expect(refresh(later)).toEqual(["ios/MikoCrew/Session.swift"]);
    expect(splits()).toEqual(["src/wakes.ts"]);
  });
});
