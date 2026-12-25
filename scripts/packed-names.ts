/**
 * Reads what a build packed and refuses an old name no rule allows
 * (docs/fork-brand.md, "The packed check"). It opens the package itself, not
 * the source it came from, so a name a build step, a tool or a template puts
 * in is found where a person or a model would meet it.
 *
 *   node scripts/packed-names.ts <package or folder>...   exits 1 naming each name found
 *   node scripts/packed-names.ts --counts <...>           how many names each rule allowed
 *
 * It reads a folder (an unpacked app, its app.asar opened too), a Linux .deb
 * with its control data and install scripts, a Windows .exe with its version
 * details, and an Android .apk with its compiled words. Opening a .deb needs
 * dpkg-deb and an .apk unzip, which GitHub's Ubuntu machines have.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, posix, relative, resolve, sep, win32 } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { isHandWritten, type KeptName, namesIn, PACKED, type PackedFile } from "./name-rules.ts";

export type PackedName = { file: string; context: string; kept?: KeptName };

type AsarNode = {
  files?: Record<string, AsarNode>;
  size?: number;
  offset?: string;
  unpacked?: boolean;
};

/** The files inside an asar archive: a Pickle header naming them, then their bytes. */
export function readAsar(archive: string): { path: string; bytes: Buffer }[] {
  const bytes = readFileSync(archive);
  const base = 8 + bytes.readUInt32LE(4);
  const header = JSON.parse(
    bytes.subarray(16, 16 + bytes.readUInt32LE(12)).toString("utf8"),
  ) as AsarNode;
  const out: { path: string; bytes: Buffer }[] = [];
  const visit = (node: AsarNode, path: string) => {
    for (const [name, child] of Object.entries(node.files ?? {})) {
      const here = path ? `${path}/${name}` : name;
      if (child.files) visit(child, here);
      else if (!child.unpacked && child.offset !== undefined) {
        const start = base + Number(child.offset);
        out.push({ path: here, bytes: bytes.subarray(start, start + (child.size ?? 0)) });
      }
    }
  };
  visit(header, "");
  return out;
}

/** Unicode escapes written out, so a name beside an escaped apostrophe reads whole. */
function unescapeText(text: string): string {
  return text.replace(/\\u([0-9a-fA-F]{4})/g, (_all, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  );
}

const SPELLED = ["infinitary", "Infinitary", "INFINITARY"] as const;
/** How far either side of a name in a binary its run of text is read first; a longer run is read on to its ends. */
const RUN = 400;

/** The run of readable text around a name at `at`, whole: a run cut short would cut another name on it in two. */
function runAt(bytes: Buffer, at: number, length: number, encoding: "latin1" | "utf16le"): string {
  const width = encoding === "latin1" ? 1 : 2;
  for (let reach = RUN; ; reach *= 4) {
    const from = Math.max(at - reach * width, at % width);
    const to = Math.min(at + (reach + length) * width, bytes.length);
    const text = bytes.subarray(from, to).toString(encoding);
    const middle = (at - from) / width;
    const ahead = text.slice(0, middle);
    // A control character ends the run, as the length before a stored word does.
    const before = /[^\p{Cc}\uFFFD]*$/u.exec(ahead)?.[0] ?? "";
    const after = /^[^\p{Cc}\uFFFD]*/u.exec(text.slice(middle))?.[0] ?? "";
    const cut =
      (before.length === ahead.length && from >= width) ||
      (after.length === text.length - middle && to <= bytes.length - width);
    if (cut) continue;
    // Windows keeps a detail's own name before its value, with one or two empty letters between.
    const detail = /\bInternalName\0{1,2}$/.test(ahead) ? "InternalName " : "";
    return detail + before + after;
  }
}

/**
 * The runs of readable text around each old name in a binary, in both ways a
 * program stores words: a byte a letter, and two, as Windows' version details
 * and Android's older string tables do.
 */
function runsOf(bytes: Buffer): string[] {
  const runs = new Set<string>();
  for (const name of SPELLED) {
    for (const encoding of ["latin1", "utf16le"] as const) {
      const wanted = Buffer.from(name, encoding);
      for (let at = bytes.indexOf(wanted); at !== -1; at = bytes.indexOf(wanted, at + 1))
        runs.add(runAt(bytes, at, name.length, encoding));
    }
  }
  return [...runs];
}

/** What a packed file's rules are: the source file it is a copy of, or the kind of file a build made. */
function kindOf(path: string): { source: string } | { packed: PackedFile } | null {
  // The source the app carries for its first mate, file for file.
  const source = /(?:^|\/)self-source\/(.+)$/.exec(path)?.[1];
  if (source) return { source };
  if (PACKED.some((each) => each.whole && each.file.test(path))) return null;
  return { packed: { path } };
}

function namesOf(path: string, bytes: Buffer): PackedName[] {
  const kind = kindOf(path);
  if (!kind || ("source" in kind && isHandWritten(kind.source))) return [];
  if (!SPELLED.some((name) => bytes.includes(name) || bytes.includes(Buffer.from(name, "utf16le"))))
    return [];
  const binary = bytes.subarray(0, 8000).includes(0);
  const texts = binary ? runsOf(bytes) : [bytes.toString("utf8")];
  return texts.flatMap((raw) => {
    const text = "source" in kind ? raw : unescapeText(raw);
    const found =
      "source" in kind ? namesIn(text, kind.source) : namesIn(text, path, kind.packed);
    return found.map((name) => ({
      file: path,
      context: text.slice(Math.max(0, name.index - 40), name.index + 50).replace(/\s+/g, " "),
      ...(name.kept ? { kept: name.kept } : {}),
    }));
  });
}

function filesUnder(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return filesUnder(path);
    return entry.isFile() ? [path] : [];
  });
}

function readFolder(folder: string, name: string): PackedName[] {
  return filesUnder(folder).flatMap((file) => {
    const path = `${name}/${relative(folder, file).split(sep).join("/")}`;
    if (!file.endsWith(".asar")) return namesOf(path, readFileSync(file));
    return readAsar(file).flatMap((each) => namesOf(`${path}/${each.path}`, each.bytes));
  });
}

function opened(name: string, open: (into: string) => void): PackedName[] {
  const into = mkdtempSync(join(tmpdir(), "packed-names-"));
  try {
    open(into);
    return readFolder(into, name);
  } finally {
    rmSync(into, { recursive: true, force: true });
  }
}

/** Each old name in a package or a folder, with the rule that allows it when one does. */
export function namesInPackage(target: string): PackedName[] {
  const name = basename(target);
  if (statSync(target).isDirectory()) return readFolder(target, name);
  if (name.endsWith(".deb"))
    return opened(name, (into) => execFileSync("dpkg-deb", ["-R", target, into]));
  if (name.endsWith(".apk"))
    return opened(name, (into) => execFileSync("unzip", ["-q", "-o", target, "-d", into]));
  return namesOf(name, readFileSync(target));
}

/**
 * Whether the script was started as the program. A Windows path (`D:\\a\\x.ts`)
 * and the module's URL path (`/D:/a/x.ts`) only agree once the URL is read as a file path.
 */
export function isMainModule(
  argv1: string,
  moduleUrl: string,
  windows = process.platform === "win32",
): boolean {
  return (windows ? win32 : posix).resolve(argv1) === fileURLToPath(moduleUrl, { windows });
}

function main(): void {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { counts: { type: "boolean" } },
  });
  if (positionals.length === 0) throw new Error("Name the package or folder to read.");
  const found = positionals.flatMap((each) => namesInPackage(resolve(each)));
  if (values.counts) {
    const counts = new Map<KeptName, number>();
    for (const { kept } of found) if (kept) counts.set(kept, (counts.get(kept) ?? 0) + 1);
    for (const [rule, count] of [...counts].sort((a, b) => b[1] - a[1]))
      console.log(`${String(count).padStart(6)}  until ${rule.until}: ${rule.why}`);
  }
  const wrong = found.filter((each) => !each.kept);
  for (const each of wrong.slice(0, 60)) console.error(`${each.file}: ...${each.context}...`);
  if (wrong.length > 0) {
    console.error(
      `::error title=An old name is left in the package::${wrong.length} names no rule in scripts/name-rules.ts allows (docs/fork-brand.md, "The packed check").`,
    );
    process.exit(1);
  }
  console.log(
    `Every name in ${positionals.map((each) => basename(each)).join(", ")} is Miko Crew's or allowed by a rule.`,
  );
}

if (process.argv[1] && isMainModule(process.argv[1], import.meta.url)) main();
