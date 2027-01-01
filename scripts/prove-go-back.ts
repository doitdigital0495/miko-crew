/**
 * Proves the way back to the previous release (docs/saved-data/before-update-copy.md):
 * the previous release's own source makes and fills a record, this source
 * keeps its copy and updates the record, going back puts the copy back, and
 * the previous source opens it again and reads the same rows. The fork
 * release workflow runs it before it assembles a release
 * (.github/workflows/fork-release.yml).
 *
 * Every record is invented, in a folder this run makes and removes.
 *
 * Run it from a clone that holds the previous release's commit:
 *   node scripts/prove-go-back.ts --previous <commit or tag>
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import type * as KnowledgeModule from "../src/core/storage/knowledgeStore.ts";
import type * as CardModule from "../src/core/storage/cardStore.ts";
import type * as DbModule from "../src/core/storage/db.ts";
import type * as CopyModule from "../src/core/storage/recordCopy.ts";
import type * as GoBackModule from "../src/core/storage/recordGoBack.ts";
import type * as FormatModule from "../src/core/storage/savedDataCompatibility.ts";
import type * as SeedModule from "../src/core/tasks/seedTask.ts";
import type * as TaskModule from "../src/core/tasks/taskService.ts";
import { type ModuleRunner, openModuleRunner, REPO_ROOT } from "./moduleRunner.ts";

const TASKS = 200;

type Source = {
  db: typeof DbModule;
  format: typeof FormatModule;
  knowledge: typeof KnowledgeModule;
  cards: typeof CardModule;
  seed: typeof SeedModule;
  tasks: typeof TaskModule;
};

async function sourceOf(runner: ModuleRunner, root: string): Promise<Source> {
  const load = <T>(path: string) => runner.import<T>(join(root, path));
  return {
    db: await load("src/core/storage/db.ts"),
    format: await load("src/core/storage/savedDataCompatibility.ts"),
    knowledge: await load("src/core/storage/knowledgeStore.ts"),
    cards: await load("src/core/storage/cardStore.ts"),
    seed: await load("src/core/tasks/seedTask.ts"),
    tasks: await load("src/core/tasks/taskService.ts"),
  };
}

/** Adds invented tasks, cards and knowledge entries through the version's own writers. */
function fill(source: Source, dir: string, prefix: string, count: number): void {
  const db = source.db.openDatabase(dir);
  try {
    const tasks = new source.tasks.TaskService({ db, strict: true });
    const cards = new source.cards.CardStore(db);
    for (let index = 0; index < count; index += 1) {
      const id = `${prefix}-task-${index}`;
      source.seed.seedTask(tasks, {
        id,
        title: `${prefix} task ${index}`,
        prompt: `Describe garden shed number ${index}. ${"An invented sentence. ".repeat(20)}`,
        status: (["completed", "queued", "cancelled", "failed"] as const)[index % 4] ?? "queued",
      });
      cards.upsert({
        id: `${prefix}-card-${index}`,
        taskId: id,
        author: "crewmate",
        priority: 30,
        title: `Paint shed ${index}`,
        meta: "crewmate 1",
        body: "<p>Green or blue?</p>",
        actions: [{ id: "green", label: "Green", default: true }],
        status: "ready",
        createdAt: 1_700_000_000_000 + index,
      });
    }
  } finally {
    db.close();
  }
  const knowledge = source.knowledge.KnowledgeStore.open(join(dir, "knowledge"));
  try {
    for (let index = 0; index < count / 10; index += 1)
      knowledge.insertEntry({
        id: `c-${prefix}-${index}`,
        scope: "captain",
        kind: "concept",
        revision: 1,
        lifecycle: "active",
        author: "captain",
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_000_000_000,
        lane: "reference",
      });
  } finally {
    knowledge.close();
  }
}

/** Every table's making and rows, in both databases, with the format marker. */
function recordOf(source: Source, dir: string) {
  const read = (path: string) =>
    source.db.readDatabaseSnapshot(path, (db) => {
      const made = db
        .prepare("SELECT type, name, sql FROM sqlite_master ORDER BY type, name")
        .all() as { type: string; name: string; sql: string | null }[];
      // A virtual table's rows are held in its own shadow tables, which are read here.
      const tables = made.filter(
        ({ type, sql }) => type === "table" && !sql?.startsWith("CREATE VIRTUAL"),
      );
      return {
        made,
        rows: tables.map(({ name }) => [name, db.prepare(`SELECT * FROM "${name}"`).all()]),
      };
    });
  return {
    main: read(join(dir, "firstmate.db")),
    knowledge: read(join(dir, "knowledge", "knowledge.db")),
    format: readFileSync(join(dir, "saved-data-format.json"), "utf8"),
  };
}

function must(condition: unknown, failure: string): asserts condition {
  if (!condition) throw new Error(`Going back is not proven: ${failure}`);
}

/** The previous release's own source, with this one's installed packages. */
function previousSource(commit: string, into: string): string {
  const root = join(into, "previous");
  mkdirSync(root);
  const archive = join(into, "previous.tar");
  const parts = ["src", "scripts", "packaging", "package.json", ".claude/skills"];
  execFileSync("git", ["archive", "--format=tar", "-o", archive, commit, ...parts], {
    cwd: REPO_ROOT,
  });
  execFileSync("tar", ["-xf", archive, "-C", root]);
  rmSync(archive);
  symlinkSync(join(REPO_ROOT, "node_modules"), join(root, "node_modules"), "dir");
  // The compiled messages are made on install, never committed.
  execFileSync(process.execPath, ["scripts/generate-messages.ts", "--compiled"], { cwd: root });
  return root;
}

/** What decides whether an update changes the saved data: both databases' versions and the format of the other files. */
type Versions = { database: number; knowledge: number; format: number };

export type Proof = {
  previous: Versions & { commit: string };
  next: Versions;
  copied: boolean;
  tasks: number;
};

export async function proveGoBack(previousCommit: string): Promise<Proof> {
  const commit = execFileSync("git", ["rev-parse", "--verify", `${previousCommit}^{commit}`], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  }).trim();
  const work = mkdtempSync(join(tmpdir(), "prove-go-back-"));
  const runners: ModuleRunner[] = [];
  try {
    const root = previousSource(commit, work);
    const previousRunner = await openModuleRunner([], root);
    runners.push(previousRunner);
    const nextRunner = await openModuleRunner();
    runners.push(nextRunner);
    const previous = await sourceOf(previousRunner, root);
    const next = await sourceOf(nextRunner, REPO_ROOT);
    const copy = await nextRunner.import<typeof CopyModule>(
      join(REPO_ROOT, "src/core/storage/recordCopy.ts"),
    );
    const back = await nextRunner.import<typeof GoBackModule>(
      join(REPO_ROOT, "src/core/storage/recordGoBack.ts"),
    );
    const versions = (source: Source): Versions => ({
      database: source.db.DATABASE_VERSION,
      knowledge: source.knowledge.KNOWLEDGE_SCHEMA_VERSION,
      format: source.format.PERSISTED_FORMAT_REVISION,
    });
    const from = versions(previous);
    const to = versions(next);
    const changes = !isDeepStrictEqual(from, to);

    const dir = join(work, "record");
    mkdirSync(dir);
    fill(previous, dir, "before", TASKS);
    const before = recordOf(previous, dir);

    const kept = await copy.keepRecordBeforeUpdate(dir, next.db.assertSavedDataCompatible(dir), {
      app: "prove-go-back",
    });
    must(Boolean(kept) === changes, "an update that changes the record kept no copy, or one that changes nothing kept one");
    fill(next, dir, "after", 10);
    must(!isDeepStrictEqual(recordOf(next, dir), before), "the updated record did not differ");

    if (changes) {
      let refused = false;
      try {
        previous.db.assertSavedDataCompatible(dir);
      } catch {
        refused = true;
      }
      // The start's check reads the main database and the format marker, never the knowledge database.
      const mustRefuse = from.database !== to.database || from.format !== to.format;
      must(
        refused || !mustRefuse,
        "the previous version opened the updated record",
      );
      const went = await back.goBack(dir);
      must(went.kind === "done", `going back answered ${went.kind}`);
      must(existsSync(join(went.newer, "firstmate.db")), "the newer record was not kept");
      must(isDeepStrictEqual(recordOf(previous, dir), before), "the record came back different");
    }

    // Opened as the previous version opens it, and used.
    fill(previous, dir, "again", 1);
    const db = previous.db.openDatabase(dir);
    try {
      const tasks = new previous.tasks.TaskService({ db, strict: true });
      for (let index = 0; index < TASKS; index += 1)
        must(tasks.get(`before-task-${index}`), `the previous version lost task ${index}`);
    } finally {
      db.close();
    }
    return {
      previous: { commit, ...from },
      next: to,
      copied: changes,
      tasks: TASKS,
    };
  } finally {
    for (const runner of runners) await runner.close();
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { previous: { type: "string" } } });
  if (!values.previous) {
    console.error("prove-go-back requires --previous <commit or tag>");
    process.exit(2);
  }
  const proof = await proveGoBack(values.previous);
  process.stdout.write(`${JSON.stringify(proof, null, 2)}\n`);
}
