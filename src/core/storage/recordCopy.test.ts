import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import {
  assertSavedDataCompatible,
  DATABASE_VERSION,
  openCheckedDatabase,
  openDatabase,
  readDatabaseSnapshot,
} from "./db";
import { KNOWLEDGE_DB_FILE, KnowledgeStore } from "./knowledgeStore";
import {
  type KeepOptions,
  keepRecordBeforeUpdate,
  noteUpdateFinished,
  UPDATE_COPY_DIR,
} from "./recordCopy";
import { finishGoBack, goBack, goBackPlan, NEWER_RECORD_PREFIX } from "./recordGoBack";

/**
 * The copy an installed update keeps before it changes the saved record, and
 * the way back. The intent is the change's own ask: "Before an installed
 * update first changes the app's saved record, make an automatic copy of it
 * and give a tested way to put that copy back under the previous version",
 * covering "a full disk, a copy cut off half way, and an update started
 * twice", where "if the copy fails, the update must not change the record".
 */

/** The version before this one, two migrations behind: an update to this one can end between them. */
const PREVIOUS = DATABASE_VERSION - 2;

function addTask(dir: string, id: string, title: string, through?: number): void {
  const db = openDatabase(dir, through);
  try {
    seedTask(new TaskService({ db, strict: true }), { id, title, status: "completed" });
  } finally {
    db.close();
  }
}

/** A data folder the previous version left, with a task and a knowledge collection. */
function previousFolder(): string {
  const dir = scratchDir("infinitary-update-copy-");
  addTask(dir, "kept-task", "Write the release notes", PREVIOUS);
  KnowledgeStore.open(join(dir, "knowledge")).close();
  return dir;
}

/** Every row of every table, as one database answers it. */
function rowsOf(path: string): Record<string, unknown[]> {
  return readDatabaseSnapshot(path, (db) => {
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND sql NOT LIKE 'CREATE VIRTUAL%' ORDER BY name",
      )
      .all() as { name: string }[];
    return Object.fromEntries(
      tables.map(({ name }) => [name, db.prepare(`SELECT * FROM "${name}"`).all()]),
    );
  });
}

function recordOf(dir: string) {
  return {
    main: rowsOf(join(dir, "firstmate.db")),
    knowledge: rowsOf(join(dir, "knowledge", KNOWLEDGE_DB_FILE)),
    format: readFileSync(join(dir, "saved-data-format.json"), "utf8"),
  };
}

/** What a start does with the copy: the check, then the copy, before anything opens the record. */
function keep(dir: string, options: Partial<KeepOptions> = {}): Promise<string | null> {
  return keepRecordBeforeUpdate(dir, assertSavedDataCompatible(dir), {
    app: "2.0.0",
    copy: copyFileSync,
    ...options,
  });
}

/** Everything in the folder but the copies, byte for byte. */
function bytesOf(dir: string): Record<string, string> {
  const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) =>
    entry.isFile(),
  );
  return Object.fromEntries(
    files.map((entry) => {
      const path = join(entry.parentPath, entry.name);
      return [path.slice(dir.length + 1), readFileSync(path).toString("base64")];
    }),
  );
}

const full = () => Object.assign(new Error("no space left on device"), { code: "ENOSPC" });

describe("the copy an update keeps before it changes the saved record", () => {
  it("puts back exactly the record the previous version left, and keeps the newer one", async () => {
    const dir = previousFolder();
    const before = recordOf(dir);
    expect(await keep(dir)).toBe(join(dir, UPDATE_COPY_DIR));
    addTask(dir, "newer-task", "Done after the update");
    const after = recordOf(dir);

    const went = await goBack(dir);

    expect(went.kind).toBe("done");
    expect(recordOf(dir)).toEqual(before);
    expect(recordOf((went as { newer: string }).newer)).toEqual(after);
    // The previous version opens it: no migration it does not know.
    const db = openDatabase(dir, PREVIOUS);
    try {
      expect(new TaskService({ db, strict: true }).get("kept-task")?.title).toBe(
        "Write the release notes",
      );
    } finally {
      db.close();
    }
  });

  it("keeps the work still in the write-ahead log of a version that ended without closing it", async () => {
    const dir = previousFolder();
    const db = openCheckedDatabase(dir, PREVIOUS);
    try {
      seedTask(new TaskService({ db, strict: true }), {
        id: "unfolded",
        title: "Still in the log",
        status: "completed",
      });
      expect(readFileSync(join(dir, "firstmate.db-wal")).length).toBeGreaterThan(0);
      const before = rowsOf(join(dir, "firstmate.db"));
      const kept = (await keep(dir)) as string;
      expect(existsSync(join(kept, "firstmate.db-wal"))).toBe(false);
      expect(rowsOf(join(kept, "firstmate.db"))).toEqual(before);
    } finally {
      db.close();
    }
  });

  it("copies nothing on a new computer, and nothing when this version changes nothing", async () => {
    const empty = scratchDir("infinitary-update-copy-new-");
    expect(await keep(empty)).toBeNull();
    expect(readdirSync(empty)).toEqual([]);
    addTask(empty, "first", "First task");
    expect(await keep(empty)).toBeNull();
    expect(readdirSync(empty)).not.toContain(UPDATE_COPY_DIR);
  });

  it("asks a disk with too little room before writing to it, and says how much it needs", async () => {
    const dir = previousFolder();
    const before = bytesOf(dir);
    let copied = 0;
    const keeping = keep(dir, {
      free: () => 1000,
      copy: (from, to) => {
        copied += 1;
        copyFileSync(from, to);
      },
    });
    await expect(keeping).rejects.toMatchObject({ reason: "room", room: { free: 1000 } });
    const error = await keeping.catch((caught) => caught);
    expect(error.room.needed).toBeGreaterThan(256 * 1024 * 1024);
    expect(copied).toBe(0);
    expect(bytesOf(dir)).toEqual(before);
  });

  it("leaves the record as it was when the disk fills half way through the copy", async () => {
    const dir = previousFolder();
    const before = bytesOf(dir);
    const keeping = keep(dir, {
      copy: (from, to) => {
        writeFileSync(to, readFileSync(from).subarray(0, 4096));
        throw full();
      },
    });
    await expect(keeping).rejects.toMatchObject({ reason: "room" });
    expect(bytesOf(dir)).toEqual(before);
  });

  it("never takes a copy whose bytes differ from the record for a whole one", async () => {
    const dir = previousFolder();
    const before = bytesOf(dir);
    const keeping = keep(dir, {
      copy: (from, to) => {
        // The same length and still a database, so only its bytes tell.
        const bytes = readFileSync(from);
        bytes[bytes.length - 1] = (bytes.at(-1) as number) ^ 1;
        writeFileSync(to, bytes);
      },
    });
    await expect(keeping).rejects.toMatchObject({ reason: "failed" });
    expect(bytesOf(dir)).toEqual(before);
  });

  it("starts over from what a killed start left, and keeps the older copy until the new one is whole", async () => {
    const dir = previousFolder();
    await keep(dir);
    addTask(dir, "between", "Done under the previous version again", PREVIOUS);
    const before = recordOf(dir);
    const older = bytesOf(join(dir, UPDATE_COPY_DIR));
    await expect(
      keep(dir, {
        copy: () => {
          throw full();
        },
      }),
    ).rejects.toMatchObject({ reason: "room" });
    expect(bytesOf(join(dir, UPDATE_COPY_DIR))).toEqual(older);
    // A start killed while it copied leaves its half beside the older copy.
    copyFileSync(join(dir, "firstmate.db"), join(dir, "half"));
    truncateSync(join(dir, "half"), 4096);
    mkdirSync(join(dir, `${UPDATE_COPY_DIR}.partial`));
    renameSync(join(dir, "half"), join(dir, `${UPDATE_COPY_DIR}.partial`, "firstmate.db"));

    const kept = (await keep(dir)) as string;

    expect(recordOf(kept)).toEqual(before);
    expect(readdirSync(dir).filter((name) => name.startsWith(UPDATE_COPY_DIR))).toEqual([
      UPDATE_COPY_DIR,
    ]);
  });

  it("keeps the whole copy when an update that ended between two migrations starts again", async () => {
    const dir = previousFolder();
    const before = recordOf(dir);
    await keep(dir);
    openDatabase(dir, PREVIOUS + 1).close();

    await keep(dir);

    expect(recordOf(join(dir, UPDATE_COPY_DIR))).toEqual(before);
    openDatabase(dir).close();
    await goBack(dir);
    expect(recordOf(dir)).toEqual(before);
  });

  it("copies afresh before the next update once this one started in full", async () => {
    const dir = previousFolder();
    await keep(dir);
    addTask(dir, "between", "Done between two updates", PREVIOUS + 1);
    await noteUpdateFinished(dir);
    const before = recordOf(dir);
    await keep(dir);
    expect(recordOf(join(dir, UPDATE_COPY_DIR))).toEqual(before);
  });
});

describe("going back to the copy kept before an update", () => {
  async function updatedFolder() {
    const dir = previousFolder();
    const before = recordOf(dir);
    await keep(dir);
    addTask(dir, "newer-task", "Done after the update");
    return { dir, before };
  }

  it.each(["saved-data-format.json", join("knowledge", KNOWLEDGE_DB_FILE), "firstmate.db"])(
    "finishes after an end just before %s goes back, and never leaves the record missing",
    async (at) => {
      const { dir, before } = await updatedFolder();
      await expect(
        goBack(dir, {
          step: (file) => {
            if (file === at) throw new Error("the power went");
          },
        }),
      ).rejects.toThrow("the power went");
      expect(existsSync(join(dir, "firstmate.db"))).toBe(true);
      // The newer version's next start finishes it before it reads the record.
      expect((await finishGoBack(dir))?.newer).toContain(NEWER_RECORD_PREFIX);
      expect(recordOf(dir)).toEqual(before);
    },
  );

  it("changes nothing when the copy is damaged or the disk is full", async () => {
    const { dir } = await updatedFolder();
    const before = bytesOf(dir);
    await expect(goBack(dir, { copy: copyFileSync, free: () => 0 })).rejects.toMatchObject({
      reason: "room",
    });
    expect(bytesOf(dir)).toEqual(before);
    truncateSync(join(dir, UPDATE_COPY_DIR, "firstmate.db"), 8192);
    const damaged = bytesOf(dir);
    expect((await goBack(dir)).kind).toBe("damaged");
    expect(bytesOf(dir)).toEqual(damaged);
  });

  it("offers nothing with no copy", async () => {
    expect((await goBackPlan(previousFolder())).kind).toBe("none");
  });

  it("offers nothing over work the previous version did since", async () => {
    const { dir } = await updatedFolder();
    await goBack(dir);
    addTask(dir, "older-again", "Done under the previous version again", PREVIOUS);
    const before = bytesOf(dir);
    expect((await goBack(dir)).kind).toBe("already");
    expect(bytesOf(dir)).toEqual(before);
  });
});
