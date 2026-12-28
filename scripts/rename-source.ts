/**
 * Renames Infinitary to Miko Crew in every file git tracks: the words, the
 * code names and the file names, by the typed rules in scripts/name-rules.ts
 * (docs/fork-brand.md). It reads nothing but the text, so the same files give
 * the same answer every time, and a second run changes nothing: that is how
 * `pnpm check` refuses a source file that brings an old name back, and how a
 * branch written before the rename, or a week of the original project's
 * changes, takes the new names before it is merged.
 *
 *   node scripts/rename-source.ts                 renames in place
 *   node scripts/rename-source.ts --check         exits 1 naming each name it would change or does not know
 *   node scripts/rename-source.ts --root <folder> another checkout of this repository
 *   node scripts/rename-source.ts --counts        how many names each rule keeps
 *
 * Plain Node type stripping, no install, so it runs on a checkout before its
 * dependencies are there.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  isHandWritten,
  isSealed,
  type KeptName,
  misplacedNamesIn,
  namesIn,
  renameShort,
  shortNamesIn,
} from "./name-rules.ts";
import { pageParts, partFingerprint } from "./page-parts.ts";

const NAME = "Miko Crew";
const JOINED = "MikoCrew";
const IN_ADDRESS = "Miko%20Crew";

// Private-use marks, so the grammar below touches only a renamed name and
// never an article that stood before "Miko Crew" already.
const MARK = "\uE000";

const FRENCH_ELISIONS: Readonly<Record<string, string>> = {
  d: "de",
  qu: "que",
  j: "je",
  n: "ne",
  s: "se",
  c: "ce",
  m: "me",
  t: "te",
  jusqu: "jusque",
  lorsqu: "lorsque",
  puisqu: "puisque",
};

/** Reports and questions go to this repository, which has no company behind it. */
const MAKER = /\bInfinitary(\\{0,2}['’]|\\u2019)s maker\b/g;

/** A file that holds German text, in the app, on a phone, on the docs site or in a store: there "an" means "to". */
const GERMAN = /(^|[/-])de(-DE)?[/.]/;

/** The words before a name that began with a vowel and no longer does: the English "an", and French elisions. */
function grammar(text: string, path: string): string {
  const article = GERMAN.test(path)
    ? text
    : text.replace(/\b([Aa])n(\s+(?:[*_`"“(]*)?\uE000)/g, "$1$2");
  return article
    .replace(
      /(\b[Dd]e |(?<![A-Za-zÀ-ÿ])[ÀàAa] )?(?<![A-Za-zÀ-ÿ])(jusqu|lorsqu|puisqu|qu|d|l|j|n|s|c|m|t)(?:\\{0,2}['’]|\\{1,2}u2019)\uE000/gi,
      (_all, preposition: string | undefined, elided: string) => {
        const key = elided.toLowerCase();
        const capital = elided[0] !== elided[0]?.toLowerCase();
        const cased = (word: string) => (capital ? word[0]?.toUpperCase() + word.slice(1) : word);
        if (key !== "l") return `${preposition ?? ""}${cased(FRENCH_ELISIONS[key] ?? elided)} ${MARK}`;
        const before = preposition?.trim();
        if (before === "de" || before === "De") return `${before[0]}u ${MARK}`;
        if (before === "à" || before === "À") return `${before === "À" ? "Au" : "au"} ${MARK}`;
        return `${preposition ?? ""}${cased("le")} ${MARK}`;
      },
    );
}

/** What one old name becomes, by its letters and what touches it. */
export function newName(name: string, given: string, after: string, path: string): string {
  // A written line break, tab or escaped character before a name is not a letter of it.
  const before = given.replace(/\\([nrt]|u[0-9a-fA-F]{4})$/, " ");
  const joined = /[A-Za-z0-9_]$/.test(before) || /^[A-Za-z0-9_]/.test(after);
  if (name === "Infinitary") {
    // German and Dutch plurals: "Infinitarys", never a code name's "Infinitarys…".
    if (/^s(?![A-Za-z0-9_])/.test(after) && !/[A-Za-z0-9_]$/.test(before)) return MARK;
    if (joined) return JOINED;
    // A search pattern that opens with the name reads words, where a path's slash follows a letter.
    if (/[\s(,=:!]\/$/.test(before) && /^['’ ]/.test(after)) return MARK;
    // A 1Password reference spells its vault's own name, and vaults are named in words.
    if (/\bop:\/\/$/.test(before)) return MARK;
    // A folder, a file or a scheme named after the app, and a user agent.
    if (/\/$/.test(before) && /^(["'`/.\\)]|$|\s)/.test(after)) return JOINED;
    if (/^\\?\/["<\\]/.test(after) || /^\/[A-Za-z0-9$.]/.test(after) || /^\\\\[A-Za-z0-9]/.test(after)) return JOINED;
    if (/^\.(xcodeproj|xcscheme|xcworkspace|swift|entitlements|app|ipa|xctest|xcarchive)\b/.test(after)) return JOINED;
    if (/^-[a-z]/.test(after) && !/[/-]$/.test(before)) return MARK;
    if (/^[-_][A-Za-z0-9$]/.test(after)) return "Miko-Crew";
    // A phone's own process in its system log, and its program in the app's bundle.
    if (/^(\|[a-z]+\))?\\?\[[\d\\(]/.test(after) || /\.app\/$/.test(before)) return JOINED;
    if (/[?&][A-Za-z_]+=$/.test(before)) return IN_ADDRESS;
    // An Android style, whose resource name takes no space.
    if (/\bTheme\.$/.test(before)) return JOINED;
    // A Swift module, and an object's own key.
    if (/\bimport $/.test(before) || (/[{,] ?$/.test(before) && /^: ['"`{[(]/.test(after))) return JOINED;
    if (/^ requires @rpath\//.test(after)) return JOINED;
    if (isJoinedAlone(path, before, after)) return JOINED;
    return MARK;
  }
  if (name === "infinitary") {
    if (/^[A-Z]/.test(after)) return "mikoCrew";
    if (/-$/.test(before) || /^s?-/.test(after)) return "miko-crew";
    return "mikocrew";
  }
  return name;
}

/** The iPhone app's target, scheme or process, or a user agent, by its bare name. */
function isJoinedAlone(path: string, before: string, after: string): boolean {
  if (/\.(pbxproj|xcscheme)$/.test(path)) return true;
  if (/(\bprocess == \\*|eventMessage CONTAINS \\*|PHONE_APP_PROCESS = |header\[2\] === |userAgent: |projectName: |\$\((PRODUCT_NAME|EXECUTABLE_NAME)\)', |path\.join\(folder, |"(ContainerName|SchemeName|XCODE_SCHEME_NAME)": |\bbinary: part === "app" \? )["']$/.test(before))
    return true;
  return (
    /^(scripts|\.github|tests|ios)\//.test(path) &&
    /(-scheme|-target|scheme[:=]|BlueprintName\s*=|TEST_TARGET_NAME\s*=)\s*["'`,\s]*$/.test(before) &&
    /^["'`,\s;]/.test(after)
  );
}

/** The text with every old name renamed that no rule keeps. */
export function renameText(given: string, path: string): string {
  const text = given.replace(MAKER, "the Miko Crew project");
  let out = "";
  let from = 0;
  for (const { index, name, renamed } of namesIn(text, path)) {
    if (!renamed) continue;
    const end = index + name.length;
    out += text.slice(from, index);
    out += newName(name, text.slice(Math.max(0, index - 40), index), text.slice(end, end + 40), path);
    from = end;
  }
  const long = out + text.slice(from);
  return renameShort(grammar(long, path).replaceAll(MARK, NAME), path);
}

/**
 * A file's path with every old name in it renamed: folders and files take the
 * code form.
 */
export function renamePath(path: string): string {
  return renameText(path, path).replaceAll(NAME, JOINED);
}

/** Every file git sees, tracked or new, so a check before a commit reads what the commit adds. */
function sourceFiles(root: string): string[] {
  return execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    cwd: root,
    maxBuffer: 1 << 28,
  })
    .toString()
    .split("\0")
    .filter(Boolean);
}

/** A file's words, or null for a link, a binary or one deleted in the working copy. */
function textOf(path: string): string | null {
  try {
    if (!lstatSync(path).isFile()) return null;
  } catch {
    return null;
  }
  const bytes = readFileSync(path);
  return bytes.subarray(0, 8000).includes(0) ? null : bytes.toString("utf8");
}

const PATH_TOKEN = /[A-Za-z0-9._-]*(?:\/[A-Za-z0-9._-]+)+/g;

/**
 * Each path in a hand-written file that names a file or folder the rename
 * moved, with where it is now. Those files are left alone otherwise, but a
 * path that leads nowhere is no name to keep.
 */
function movedPathsIn(root: string, text: string): { index: number; was: string; now: string }[] {
  const there = (path: string) => existsSync(join(root, path));
  return [...text.matchAll(PATH_TOKEN)].flatMap(({ index, 0: token }) => {
    const was = token.replace(/\.+$/, "");
    if (!/infinitary/i.test(was)) return [];
    const now = renamePath(was);
    return now !== was && there(now) && !there(was) ? [{ index, was, now }] : [];
  });
}

export type Finding = { path: string; line: number; context: string; unknown: boolean };

function findingsOf(text: string, path: string): Finding[] {
  const at = (index: number, unknown: boolean): Finding => ({
    path,
    line: text.slice(0, index).split("\n").length,
    context: text.slice(Math.max(0, index - 30), index + 40).replace(/\s+/g, " "),
    unknown,
  });
  return [
    ...namesIn(text, path)
      .filter((name) => !name.kept)
      .map((name) => at(name.index, !name.renamed)),
    ...shortNamesIn(text, path).map((index) => at(index, false)),
    ...misplacedNamesIn(text).map((index) => at(index, false)),
  ];
}

export function checkSource(root: string): Finding[] {
  return sourceFiles(root).flatMap((path) => {
    if (isSealed(path)) return [];
    const text = textOf(join(root, path));
    if (isHandWritten(path))
      return movedPathsIn(root, text ?? "").map(({ index, was, now }) => ({
        path,
        line: (text ?? "").slice(0, index).split("\n").length,
        context: `${was} is now ${now}`,
        unknown: false,
      }));
    const found = text === null ? [] : findingsOf(text, path);
    const named = renamePath(path);
    return named === path
      ? found
      : [...found, { path, line: 0, context: `the file is named ${named}`, unknown: false }];
  });
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** The lockfile names each dependency patch by its hash, and an install refuses one that differs. */
function relock(root: string, patches: ReadonlyMap<string, string>): void {
  const lock = join(root, "pnpm-lock.yaml");
  const text = textOf(lock);
  if (text === null) return;
  writeFileSync(
    lock,
    text.replace(/(?<=patch_hash=|: )[0-9a-f]{64}\b/g, (hash) => patches.get(hash) ?? hash),
  );
}

const DOCS_PAGES = /^docs-site\/src\/content\/docs\/.*\.mdx?$/;

/** A translated page names each English part it was written from by its fingerprint, which the rename changed. */
function restamp(root: string, paths: readonly string[], parts: ReadonlyMap<string, string>): void {
  for (const path of paths) {
    const text = textOf(join(root, path));
    if (text === null) continue;
    const read = text.replace(
      /(?<=^ {4}")[0-9a-f]{16}(?="$)/gm,
      (recorded) => parts.get(recorded) ?? recorded,
    );
    if (read !== text) writeFileSync(join(root, path), read);
  }
}

/** Renames every file git sees, its words first. Returns how many files changed and how many moved. */
export function renameSource(root: string): { changed: number; moved: number } {
  let changed = 0;
  let moved = 0;
  const left = new Set<string>();
  const patches = new Map<string, string>();
  const pages: string[] = [];
  const parts = new Map<string, string>();
  for (const path of sourceFiles(root)) {
    if (isHandWritten(path)) continue;
    const text = textOf(join(root, path));
    const renamed = text === null ? null : renameText(text, path);
    if (text !== null && renamed !== null && renamed !== text) {
      writeFileSync(join(root, path), renamed);
      changed += 1;
      if (path.endsWith(".patch")) patches.set(sha256(text), sha256(renamed));
      if (DOCS_PAGES.test(path)) {
        const after = pageParts(renamed);
        for (const [index, part] of pageParts(text).entries())
          parts.set(partFingerprint(part.text), partFingerprint(after[index]?.text ?? part.text));
      }
    }
    const named = renamePath(path);
    if (DOCS_PAGES.test(path)) pages.push(named);
    if (named === path) continue;
    try {
      lstatSync(join(root, path));
    } catch {
      continue;
    }
    mkdirSync(dirname(join(root, named)), { recursive: true });
    renameSync(join(root, path), join(root, named));
    left.add(dirname(path));
    moved += 1;
  }
  for (const path of sourceFiles(root)) {
    if (!isHandWritten(path) || isSealed(path)) continue;
    const text = textOf(join(root, path));
    if (text === null) continue;
    const moves = movedPathsIn(root, text);
    if (moves.length === 0) continue;
    writeFileSync(
      join(root, path),
      moves.reduceRight(
        (words, { index, was, now }) =>
          words.slice(0, index) + now + words.slice(index + was.length),
        text,
      ),
    );
    changed += 1;
  }
  if (patches.size > 0) relock(root, patches);
  if (parts.size > 0) restamp(root, pages, parts);
  // Folders the moves emptied; one that still holds an untracked file stays.
  for (const folder of [...left].sort((a, b) => b.length - a.length)) {
    for (let each = folder; each !== "."; each = dirname(each)) {
      try {
        rmdirSync(join(root, each));
      } catch {
        break;
      }
    }
  }
  return { changed, moved };
}

function counts(root: string): Map<KeptName, number> {
  const found = new Map<KeptName, number>();
  for (const path of sourceFiles(root)) {
    if (isHandWritten(path)) continue;
    const text = textOf(join(root, path));
    if (text === null) continue;
    for (const { kept } of namesIn(text, path)) {
      if (kept) found.set(kept, (found.get(kept) ?? 0) + 1);
    }
  }
  return found;
}

function main(): void {
  const { values } = parseArgs({
    options: {
      root: { type: "string" },
      check: { type: "boolean" },
      counts: { type: "boolean" },
    },
  });
  const root = resolve(values.root ?? process.cwd());
  if (values.counts) {
    for (const [rule, count] of [...counts(root)].sort((a, b) => b[1] - a[1])) {
      console.log(`${String(count).padStart(6)}  until ${rule.until}: ${rule.why}`);
    }
    return;
  }
  if (!values.check) {
    const { changed, moved } = renameSource(root);
    console.log(`Renamed names in ${changed} files and moved ${moved}.`);
  }
  const found = checkSource(root).filter((each) => values.check || each.unknown);
  for (const each of found.slice(0, 60)) {
    console.error(
      `${each.path}:${each.line}: ${each.unknown ? "an old name no rule knows" : "an old name"}: ...${each.context}...`,
    );
  }
  if (found.length > 0) {
    console.error(
      `${found.length} old names. Run \`node scripts/rename-source.ts\`; a name that must stay gets a rule in scripts/name-rules.ts saying why.`,
    );
    process.exit(1);
  }
  if (values.check) console.log("Every name in the source is Miko Crew's or kept by a rule.");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
