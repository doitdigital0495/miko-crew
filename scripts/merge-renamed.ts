/**
 * Merges work written in the old names into the branch checked out here, or
 * the renamed main into a branch from before the rename (docs/fork-brand.md,
 * "Merging what still has the old names").
 *
 *   node scripts/merge-renamed.ts <commit>
 *
 * A plain merge conflicts wherever this side changed a line the rename also
 * touched, since the commit both sides grew from still has the old names.
 * This renames all three - that commit, this branch and the other - by the
 * rules of the script here and merges those, so a conflict is always a real
 * difference. The merge is left uncommitted, with the other commit itself as
 * its second parent, and files that conflict are left unmerged, as `git
 * merge` leaves them: exit 1 names them.
 */
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

/** Files a script writes whole, so this side's stand until the generators run again. */
const GENERATED = /\.generated\.[a-z]+$/;
const RENAME = join(import.meta.dirname, "rename-source.ts");
const BUFFER = { maxBuffer: 1 << 28 };

function git(cwd: string, args: string[], input?: string): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", input, stdio: "pipe", ...BUFFER }).trim();
}

/** The tree of the commit checked out in `into` as the script renames it, and its words about names it does not know. */
async function renamed(into: string) {
  const run = promisify(execFile);
  await run("git", ["reset", "--quiet", "--hard"], { cwd: into });
  // Exit 1 is a lowercase name no rule knows, left as it is: the merge goes on and names it.
  const said = await run(process.execPath, [RENAME, "--root", into], BUFFER).catch(
    (error: { code?: number; stdout?: string; stderr?: string }) => {
      if (error.code !== 1 || !error.stdout) throw error;
      return { stdout: error.stdout, stderr: error.stderr ?? "" };
    },
  );
  git(into, ["add", "--all"]);
  return { tree: git(into, ["write-tree"]), unknown: said.stderr.trim() };
}

/** Each commit's renamed tree, made side by side in working copies of its own. */
async function renamedTrees(root: string, revs: readonly string[]) {
  const at = mkdtempSync(join(tmpdir(), "merge-renamed-"));
  const folders = revs.map((_, index) => join(at, String(index)));
  try {
    // One at a time: git reads every working copy's record as it adds one, and fails on a half-written one.
    for (const [index, rev] of revs.entries())
      git(root, ["worktree", "add", "--quiet", "--no-checkout", "--detach", folders[index] as string, rev]);
    // Each ends before the folders go, one that fails too.
    const made = await Promise.allSettled(folders.map(renamed));
    return made.map((each) => {
      if (each.status === "rejected") throw each.reason;
      return each.value;
    });
  } finally {
    for (const folder of folders)
      spawnSync("git", ["worktree", "remove", "--force", folder], { cwd: root });
    rmSync(at, { recursive: true, force: true });
  }
}

export type Merged = { conflicts: string[]; unknown: string };

export async function mergeRenamed(root: string, other: string): Promise<Merged> {
  // An untracked file counts too: read-tree below would write over it.
  if (git(root, ["status", "--porcelain"]))
    throw new Error("Commit or set aside the changes here first.");
  const theirs = git(root, ["rev-parse", "--verify", `${other}^{commit}`]);
  const base = git(root, ["merge-base", "HEAD", theirs]);
  if (base === theirs) throw new Error(`${other} is already in this branch.`);
  const [from, ours, brought] = await renamedTrees(root, [base, "HEAD", theirs]);
  if (!from || !ours || !brought) throw new Error("A renamed tree is missing.");
  const commit = (tree: string, parents: string[]) =>
    git(root, ["commit-tree", tree, ...parents.flatMap((parent) => ["-p", parent])], "renamed\n");
  const start = commit(from.tree, []);
  const merge = spawnSync(
    "git",
    [
      "merge-tree",
      "--write-tree",
      "--no-messages",
      "-z",
      commit(ours.tree, [start]),
      commit(brought.tree, [start]),
    ],
    { cwd: root, encoding: "utf8", ...BUFFER },
  );
  // 0 is a clean merge and 1 one with conflicts; anything else is git's own failure.
  if (merge.status !== 0 && merge.status !== 1) throw new Error(merge.stderr);
  const [tree, ...stages] = merge.stdout.split("\0").filter(Boolean);
  if (!tree) throw new Error("git merge-tree named no tree.");
  git(root, ["merge", "--quiet", "--strategy=ours", "--no-ff", "--no-commit", theirs]);
  git(root, ["read-tree", "-u", "--reset", tree]);
  const pathOf = (stage: string) => stage.slice(stage.indexOf("\t") + 1);
  // Stage 2 is this side's version, which a file only the other side has lacks.
  const remade = stages.filter((stage) => / 2\t/.test(stage)).map(pathOf).filter((path) => GENERATED.test(path));
  if (remade.length > 0) git(root, ["checkout", ours.tree, "--", ...remade]);
  const left = stages.filter((stage) => !remade.includes(pathOf(stage)));
  const conflicts = [...new Set(left.map(pathOf))];
  if (conflicts.length > 0) {
    const gone = conflicts.map((path) => `0 ${"0".repeat(40)}\t${path}`);
    git(root, ["update-index", "-z", "--index-info"], [...gone, ...left, ""].join("\0"));
  }
  return { conflicts, unknown: brought.unknown };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [other] = process.argv.slice(2);
  if (!other) throw new Error("Name the commit to merge.");
  const { conflicts, unknown } = await mergeRenamed(process.cwd(), other);
  if (unknown) console.error(unknown);
  for (const path of conflicts) console.error(`conflict: ${path}`);
  console.log(
    `Merged ${other} in this project's names, not committed yet${conflicts.length > 0 ? `; ${conflicts.length} files conflict` : ""}. Run the generators, then commit.`,
  );
  if (conflicts.length > 0) process.exitCode = 1;
}
