/**
 * Writes `scripts/upstream-long-files.json`, the code files that were already
 * near or past the size check's warning line in the upstream commit this
 * project last took in (docs/testing/files-long-upstream.md).
 * Splitting one of them here would leave upstream's later changes to it to be
 * merged by hand, so `file-sizes.ts --warn` passes over them.
 *
 *   node scripts/upstream-long-files.ts <upstream commit>
 *
 * Each sync runs it after its merge (docs/fork-brand.md), so a file upstream
 * has split leaves the list and is warned about here again. Paths are in this
 * project's names, and a file only upstream has is left out. Plain Node type
 * stripping, no install.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isCodeFile, SIZE_WARNING_LEAD, SIZE_WARNING_LINE, UPSTREAM_LONG_FILES } from "./file-sizes.ts";
import { renamePath } from "./rename-source.ts";

export function upstreamLongFiles(root: string, commit: string): string[] {
  const git = (args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });
  const sha = git(["rev-parse", "--verify", `${commit}^{commit}`]).trim();
  const tracked = new Set(git(["ls-files", "-z"]).split("\0"));
  // Every line matches the empty pattern, so the count is the file's length;
  // -a counts a source file that holds a NUL, which git takes for a binary.
  const counts = git(["grep", "-a", "-c", "-z", "-e", "", sha]);
  const long: string[] = [];
  for (const row of counts.split("\n").filter(Boolean)) {
    const [named = "", lines] = row.split("\0");
    if (Number(lines) < SIZE_WARNING_LINE - SIZE_WARNING_LEAD) continue;
    const path = renamePath(named.slice(sha.length + 1));
    if (isCodeFile(path) && tracked.has(path)) long.push(path);
  }
  return long.sort();
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [commit] = process.argv.slice(2);
  if (!commit) throw new Error("Name the upstream commit this project last took in.");
  const root = process.cwd();
  const long = upstreamLongFiles(root, commit);
  writeFileSync(join(root, UPSTREAM_LONG_FILES), `${JSON.stringify(long, null, 2)}\n`);
  console.log(`${UPSTREAM_LONG_FILES}: ${long.length} files already long upstream.`);
}
