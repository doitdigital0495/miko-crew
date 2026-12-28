import { execFile } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import electronPath from "electron";
import { DATABASE_VERSION, openDatabase, readDatabaseSnapshot } from "../../src/core/storage/db";
import { NEWER_RECORD_PREFIX } from "../../src/core/storage/recordGoBack";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { scratchDir } from "../helpers/scratchDirs";
import { endCommands, run, runEnv } from "./commandRun";
import { builtAppDir } from "./launch";

/**
 * The update's ask, "make an automatic copy of it and give a tested way to
 * put that copy back", on the built app: a record two migrations behind is
 * updated by a run, and `go-back` answers on a computer with no screen,
 * where Electron ends a command that lets it look for one.
 */

const PREVIOUS = DATABASE_VERSION - 2;

test.afterEach(endCommands);

function goBack(env: Record<string, string>, ...words: string[]) {
  return new Promise<{ code: number; out: string; error: string }>((resolve) => {
    execFile(
      electronPath as unknown as string,
      [builtAppDir(), "go-back", ...words],
      { env, cwd: scratchDir("go-back-command-cwd-") },
      (error, out, stderr) => resolve({ code: error ? Number(error.code) : 0, out, error: stderr }),
    );
  });
}

const read = (dir: string) =>
  readDatabaseSnapshot(join(dir, "firstmate.db"), (db) => ({
    migrations: db.prepare("SELECT count(*) AS had FROM schema_migrations").get(),
    tasks: db.prepare("SELECT id, title, status FROM tasks ORDER BY id").all(),
  }));

test("an update keeps the record it is about to change, and go-back puts it back with no screen", async () => {
  const data = scratchDir("go-back-command-data-");
  const older = openDatabase(data, PREVIOUS);
  seedTask(new TaskService({ db: older, strict: true }), {
    id: "kept-task",
    title: "Write the release notes",
    status: "completed",
  });
  older.close();
  const before = read(data);
  expect(before.migrations).toEqual({ had: PREVIOUS });

  const env = await runEnv(data);
  const updating = run(env);
  await updating.started();
  expect(updating.notes().some((note) => note.startsWith("[start] saved-data-copy:"))).toBe(true);

  const whileOpen = await goBack(env, "yes");
  expect(whileOpen.code).toBe(1);
  expect(existsSync(join(data, "going-back"))).toBe(false);

  updating.child.kill("SIGTERM");
  expect(await updating.exited).toBe(0);
  expect(read(data).migrations).toEqual({ had: DATABASE_VERSION });

  const asked = await goBack(env);
  expect(asked.code).toBe(0);
  expect(asked.out).toContain("infinitary go-back yes");
  expect(read(data).migrations).toEqual({ had: DATABASE_VERSION });

  const went = await goBack(env, "yes");
  expect(went.code, went.error).toBe(0);
  expect(read(data)).toEqual(before);
  const newer = readdirSync(data).filter((name) => name.startsWith(NEWER_RECORD_PREFIX));
  expect(newer).toHaveLength(1);
  expect(went.out).toContain(join(data, String(newer[0])));
  expect(read(join(data, String(newer[0]))).migrations).toEqual({ had: DATABASE_VERSION });
});
