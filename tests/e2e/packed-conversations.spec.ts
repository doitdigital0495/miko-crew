import { readdirSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { expect, test } from "@playwright/test";
import { appPathsFor, crewmateSessionsDir } from "../../src/core/paths";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import {
  claudeConversation,
  piConversation,
  writeConversation,
} from "../helpers/savedConversation";
import { scratchDir } from "../helpers/scratchDirs";
import { observeBody } from "./frames";
import { launchApp } from "./launch";

/**
 * The ask: "Compress the conversation files (.jsonl) of closed tasks, so the
 * home computer's disk stops filling with them, while every screen still
 * reads them" (docs/task-retention.md, "A closed task's conversations").
 * @journey-area src/core/tasks/packedConversations.ts
 * @journey-area src/core/storage/packedSession.ts
 */

const SESSION = "b0cd136b-1ae0-4fc3-b4e1-3c8a17807411";
/** Past one of the frames a packed conversation is made of. */
const TURNS = 200;

test("closed tasks' conversations are compressed at the start, and the record and Observe still read all of them", async () => {
  const userDataDir = scratchDir("miko-crew-packed-");
  const fileOf = (id: string, name: string) =>
    join(crewmateSessionsDir(appPathsFor(userDataDir), id), name);
  const claude = fileOf("claude", `${SESSION}.jsonl`);
  const pi = fileOf("pi", "2026-12-13T09-00-00-000Z_01a0cce0.jsonl");
  const open = fileOf("open", `${SESSION}.jsonl`);
  const said = claudeConversation(SESSION, TURNS);
  writeConversation(claude, said);
  writeConversation(open, said);
  writeConversation(pi, piConversation("01a0cce0", TURNS));

  const db = openDatabase(userDataDir);
  // The conversations' turns are written from 9:00 on.
  let at = Date.UTC(2026, 11, 13, 8);
  const tasks = new TaskService({ db, strict: true, now: () => at });
  seedTask(tasks, { id: "claude", title: "Check every part", status: "idle" });
  seedTask(tasks, { id: "pi", title: "Check with Pi", status: "idle", sessionFile: pi });
  seedTask(tasks, { id: "open", title: "Check the open parts", status: "idle" });
  at = Date.UTC(2026, 11, 13, 10);
  for (const id of ["claude", "pi"]) {
    tasks.close(id, { status: "done", reason: "merged", actor: "host" });
    tasks.placement.markWorkspaceRemoved(id);
  }
  db.close();

  const { page, close } = await launchApp({ userDataDir });
  try {
    for (const file of [claude, pi])
      await expect.poll(() => readdirSync(dirname(file))).toEqual([`${basename(file)}.zst`]);
    expect(statSync(`${claude}.zst`).size).toBeLessThan(Buffer.byteLength(said) / 4);
    expect(readdirSync(dirname(open))).toEqual([basename(open)]);

    const detail = await page.evaluate((id) => window.mikocrew.tasks.detail(id), "claude");
    expect(detail.activityLog.flatMap((row) => row.actions ?? [])).toHaveLength(TURNS);

    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("tab", { name: "Observe" }).click();
    const frame = observeBody(page);
    await frame.locator('[data-observe-session="pi"]').dispatchEvent("click");
    const transcript = frame.locator("[data-observe-transcript]");
    await expect(transcript.getByText(`(0,${TURNS - 1}): checked in`)).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("newest-turns.png") });
    await transcript.evaluate((el) => {
      el.scrollTop = 0;
    });
    await expect(transcript.getByText("Check part 0", { exact: true })).toBeInViewport();
    await page.screenshot({ path: test.info().outputPath("oldest-turns.png") });
  } finally {
    await close();
  }
});
