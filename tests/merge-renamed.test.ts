import { execFileSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { mergeRenamed } from "../scripts/merge-renamed.ts";
import { renameSource } from "../scripts/rename-source.ts";
import { hostEnv } from "../src/core/hostEnv";
import { scratchDir } from "./helpers/scratchDirs";

/**
 * The captain keeps the weekly sync with upstream after the rename: "take
 * everything, with conflicts to solve". So an upstream change must arrive in
 * Miko Crew's names, and only a real difference may be left to solve.
 */
describe("merging work written in the old names", { timeout: 20_000 }, () => {
  function project() {
    const root = scratchDir("merge-renamed-");
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: root, env: hostEnv(), encoding: "utf8" }).trim();
    const write = (path: string, text: string) => writeFileSync(join(root, path), text);
    const read = (path: string) => readFileSync(join(root, path), "utf8");
    const commit = (subject: string) => {
      git("add", "--all");
      git("commit", "--quiet", "-m", subject);
      return git("rev-parse", "HEAD");
    };
    git("init", "--quiet", "--initial-branch=main");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@localhost");
    write("run.md", "Infinitary runs on Linux.\n\nOpen Infinitary with one command.\n");
    write("infinitary.ts", 'export const title = "Infinitary";\n');
    const base = commit("base");
    // Upstream words the second line anew and adds a file, in its own names.
    git("switch", "--quiet", "--create", "upstream");
    write("run.md", "Infinitary runs on Linux.\n\nOpen Infinitary with two commands.\n");
    write("new.md", "An Infinitary page.\n");
    const upstream = commit("upstream");
    // This project renames everything and says more on the first line.
    git("switch", "--quiet", "main");
    renameSource(root);
    write("run.md", read("run.md").replace("on Linux.", "on Linux and Windows."));
    const main = commit("rename");
    return { root, git, write, read, commit, base, upstream, main };
  }

  it("brings an upstream change over in this project's names, with nothing to solve", async () => {
    const { root, git, read, commit, main, upstream } = project();
    expect(await mergeRenamed(root, "upstream")).toMatchObject({ conflicts: [] });
    commit("sync");
    expect(read("run.md")).toBe(
      "Miko Crew runs on Linux and Windows.\n\nOpen Miko Crew with two commands.\n",
    );
    expect(read("new.md")).toBe("A Miko Crew page.\n");
    // The history keeps upstream's own commit, which its release tags name.
    expect(git("rev-parse", "HEAD^1", "HEAD^2").split("\n")).toEqual([main, upstream]);
    expect(git("worktree", "list").split("\n")).toHaveLength(1);
  });

  it("brings a branch from before the rename up to date with the renamed main", async () => {
    const { root, git, read } = project();
    git("switch", "--quiet", "upstream");
    expect(await mergeRenamed(root, "main")).toMatchObject({ conflicts: [] });
    expect(read("run.md")).toBe(
      "Miko Crew runs on Linux and Windows.\n\nOpen Miko Crew with two commands.\n",
    );
  });

  it("keeps this side's copy of a generated file both changed, and refuses to write over a new file", async () => {
    const { root, git, write, read, commit } = project();
    write("words.generated.ts", "// Miko Crew, here\n");
    commit("generated here");
    git("switch", "--quiet", "upstream");
    write("words.generated.ts", "// Infinitary, upstream\n");
    commit("generated upstream");
    git("switch", "--quiet", "main");
    write("new.md", "Not committed yet.\n");
    await expect(mergeRenamed(root, "upstream")).rejects.toThrow("Commit or set aside");
    expect(read("new.md")).toBe("Not committed yet.\n");
    rmSync(join(root, "new.md"));
    expect(await mergeRenamed(root, "upstream")).toMatchObject({ conflicts: [] });
    expect(read("words.generated.ts")).toBe("// Miko Crew, here\n");
    expect(read("new.md")).toBe("A Miko Crew page.\n");
  });

  it("leaves two different edits of one line unmerged for a person to solve", async () => {
    const { root, git, write, read, commit } = project();
    write("run.md", read("run.md").replace("with one command", "from the menu"));
    commit("other words");
    expect(await mergeRenamed(root, "upstream")).toMatchObject({ conflicts: ["run.md"] });
    expect(git("diff", "--name-only", "--diff-filter=U")).toBe("run.md");
    expect(read("run.md")).toContain("Open Miko Crew with two commands.");
  });
});
