import { expect, type Page, test } from "@playwright/test";
import { openDatabase } from "../../src/core/storage/db";
import { TaskStore } from "../../src/core/storage/taskRecords";
import type { TaskView } from "../../src/shared/tasks";
import { scratchDir } from "../helpers/scratchDirs";
import { type GitHubStub, seedGitHubSignIn, seedRepo, startGitHubStub } from "./githubStub";
import { type LaunchedApp, launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { SPAWN_PROMPT_MARKER } from "./mockProvider";
import { seedHostedOrigins, seedProject } from "./projectSeed";
import { promptInput } from "./prompt";
import { readSavedData } from "./savedData";
import {
  APPROVE,
  carriedWrite,
  EFFECT_ID,
  issueBody,
  KEEP_CARD,
  KEEP_MARKER,
  KEEP_TITLE,
  REWORD_CARD,
  REWORD_MARKER,
  REWORD_TITLE,
} from "./scenarios/carriedWrite";
import { showCard, shownCard } from "./stack";
import { focusOn } from "./windowKeys";

/**
 * INF-16179's goal: "A validation write's reviewer clearance and the
 * captain's approval survive a new commit or scenario revision that leaves
 * the write's request, body and scenario unchanged, so the captain is not
 * asked again."
 *
 * 1. A Careful builder's card asking for an exact GitHub write the reviewer
 *    cleared keeps the captain's click through a fix and another check's
 *    rewording; the write then waits for a review of the fix's version and
 *    sends once there, with no new request or card.
 * 2. A rewording of the write's own check under the waiting card still asks
 *    again.
 *
 * Real: the repository, each task's working copy and commits, the
 * validation record and its one writer, the review handoffs, the card frame,
 * the captain's chrome click and the forge write gate. Stand-ins: the models
 * (`carriedWrite`) and GitHub (`./githubStub.ts`).
 */

const REPO_NAME = "carrylab";
let launched: LaunchedApp;
let github: GitHubStub;
let userDataDir: string;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  userDataDir = scratchDir("miko-crew-carried-write-");
  const repo = seedRepo(userDataDir);
  github = await startGitHubStub();
  seedGitHubSignIn(userDataDir);
  const db = openDatabase(userDataDir);
  seedProject(db, {
    id: "repo-carrylab",
    path: repo.repoDir,
    name: REPO_NAME,
    setupKind: "clone",
    origin: `https://github.com/o/${REPO_NAME}.git`,
    runsOn: null,
    delivery: "direct-pr",
  });
  seedHostedOrigins(db, userDataDir);
  db.close();
  launched = await launchApp({
    withMockProvider: true,
    scenarios: [carriedWrite],
    userDataDir,
    env: github.env,
  });
  await resizeWindow(launched.app, launched.page, { width: 1280, height: 900 });
});

test.afterAll(async () => {
  await launched.close();
  await github.close();
});

async function start(page: Page, title: string): Promise<void> {
  const input = promptInput(page);
  await input.click();
  await input.fill(`${SPAWN_PROMPT_MARKER} ${title}`);
  await input.press("Enter");
}

async function taskOf(page: Page, marker: string): Promise<string> {
  let id: string | undefined;
  await expect
    .poll(async () => {
      id = (await page.evaluate(() => window.mikocrew.tasks.board())).tasks.find((item: TaskView) =>
        item.title.includes(marker),
      )?.id;
      return id;
    })
    .toBeDefined();
  return String(id);
}

/** A task's delivery as the core saved it: the permission states are facts the view does not carry. */
const stored = (id: string) =>
  readSavedData(userDataDir, (db) => new TaskStore(db).get(id)?.delivery);

const writeAsked = (id: string) =>
  stored(id)?.liveValidation?.permissions.find((item) => item.request.id === EFFECT_ID);

/** The issues GitHub opened for one builder's write, which its body names. */
const issuesFor = (marker: string) =>
  github.openedIssues().filter((issue) => issue.body === issueBody(marker));

async function approve(page: Page, title: string): Promise<void> {
  await showCard(page, title);
  const button = page.getByRole("button", { name: APPROVE.label, exact: true });
  await focusOn(button);
  await button.press("Enter");
}

/** Waits for the builder's card and the check it reworded while the card waits. */
async function cardAfterRewording(page: Page, title: string, marker: string): Promise<string> {
  const id = await taskOf(page, marker);
  await expect
    .poll(() => stored(id)?.liveValidation?.scenarioRevision, { timeout: 60_000 })
    .toBe(2);
  // An earlier test's card may hold the stage.
  await showCard(page, title);
  return id;
}

// Upstream keeps a cleared write across a fix; Miko Crew holds that (`VALIDATION_WRITES_CARRY`).
test("the captain's click on a write cleared before a fix asks again, and nothing is sent", async () => {
  const { page } = launched;
  await start(page, KEEP_TITLE);
  const id = await cardAfterRewording(page, KEEP_CARD, KEEP_MARKER);
  const asked = writeAsked(id)?.request.head;
  const fixed = stored(id)?.validationHead;
  expect(asked).toMatch(/^[0-9a-f]{40}$/);
  expect(fixed).toMatch(/^[0-9a-f]{40}$/);
  expect(fixed).not.toBe(asked);

  await approve(page, KEEP_CARD);
  await expect(shownCard(page, "This validation question needs a new answer")).toBeVisible();
  await expect.poll(() => writeAsked(id)?.state).toBe("expired");
  expect(issuesFor(KEEP_MARKER)).toEqual([]);
});

test("a rewording of the write's own check under its waiting card still asks again", async () => {
  const { page } = launched;
  await start(page, REWORD_TITLE);
  const id = await cardAfterRewording(page, REWORD_CARD, REWORD_MARKER);

  await approve(page, REWORD_CARD);
  await expect(shownCard(page, "This validation question needs a new answer")).toBeVisible();
  await expect.poll(() => writeAsked(id)?.state).toBe("expired");
  expect(issuesFor(REWORD_MARKER)).toEqual([]);
});
