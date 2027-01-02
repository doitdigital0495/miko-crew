import { join } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import * as m from "../../src/shared/i18n/messages.generated";
import { INTEGRATION_APPROVAL_WORDS, INTEGRATION_ASK_WORDS } from "../../src/shared/integrations";
import { scratchDir } from "../helpers/scratchDirs";
import { askTitle, pressAllow } from "./allowMenu";
import { cardBody } from "./frames";
import { type GitHubStub, seedGitHubSignIn, startGitHubStub } from "./githubStub";
import { type LaunchedApp, launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { SPAWN_PROMPT_MARKER } from "./mockProvider";
import { heroShot, regionShot } from "./pictures";
import { promptInput } from "./prompt";
import {
  GITHUB_PLACE_CALLS,
  GITHUB_PLACE_MARKER,
  GITHUB_PLACE_REASON,
  githubPlaceAllow,
} from "./scenarios/githubPlaceAllow";
import { showCard, shownCard } from "./stack";
import { pressKey } from "./windowKeys";

let launched: LaunchedApp | undefined;
let github: GitHubStub | undefined;

test.afterEach(async () => {
  await launched?.close();
  await github?.close();
});

const titles = (page: Page) =>
  page.evaluate(async () => (await window.mikocrew.cards.list()).map((card) => card.title));

async function approval(page: Page, title: string) {
  await expect.poll(() => titles(page), { timeout: 60_000 }).toContain(title);
  await showCard(page, title);
  return shownCard(page, title);
}

// INF-7339 piece 1, the captain's picks "Adds and changes inside the same
// place; removals ask separately" and "Answer in the footer": a crewmate's
// task yes on one action in a GitHub repository runs the same action there
// without a card, and a removal there, another action, still asks.
test("a crewmate's task yes on GitHub covers that action anywhere in the project, and a removal still asks", async () => {
  test.setTimeout(240_000);
  const userDataDir = scratchDir("miko-crew-place-allow-");
  seedGitHubSignIn(userDataDir);
  github = await startGitHubStub({ host: "github.com" });
  launched = await launchApp({
    withMockProvider: true,
    scenarios: [githubPlaceAllow],
    userDataDir,
    env: github.env,
  });
  const { app, page } = launched;
  // A removal starts off, and only the captain turns it on.
  await page.evaluate(() =>
    window.mikocrew.integrations.configure("github", { actions: { delete_comment: true } }),
  );
  const input = promptInput(page);
  await input.click();
  await input.fill(`${SPAWN_PROMPT_MARKER} ${GITHUB_PLACE_MARKER}`);
  await input.press("Enter");

  const changeTitle = askTitle.change(GITHUB_PLACE_MARKER, "octo/meterlab");
  const card = await approval(page, changeTitle);
  const body = cardBody(page, changeTitle);
  await expect(body.locator("[data-miko-ask-facts]")).toContainText("octo/meterlab");
  await expect(body.locator("[data-miko-ask-facts]")).toContainText(
    INTEGRATION_ASK_WORDS.addOrChange("issues"),
  );
  await expect(body.locator("[data-miko-ask-facts]")).toContainText(GITHUB_PLACE_REASON);
  await expect(body.locator("[data-miko-ask-reach]")).toContainText(
    INTEGRATION_ASK_WORDS.taskInProject,
  );
  await expect(body.locator("[data-miko-ask-still]")).toHaveText(
    `${INTEGRATION_ASK_WORDS.stillElse} ${INTEGRATION_ASK_WORDS.stillScreened}`,
  );
  // The exact request waits in its fold until the captain opens it.
  const call = body.locator("[data-miko-ask-whole] [data-miko-call]");
  await expect(call).toBeHidden();
  const evidenceDir = process.env.INFINITARY_TASK_EVIDENCE_DIR;
  if (evidenceDir) {
    await resizeWindow(app, page, { width: 1280, height: 900 });
    const maximize = card.locator('[data-card-size-toggle="maximize"]');
    if (await maximize.count()) await pressKey(maximize, "Enter");
    await regionShot(card, join(evidenceDir, "change-card-after.png"));
    await heroShot(app, page, { region: card, name: "integration-task-yes-covers-project" });
  }
  await pressKey(body.locator("[data-miko-ask-whole] summary"), "Enter");
  await expect(call).toBeVisible();
  await expect(call).toContainText(GITHUB_PLACE_CALLS[0].path);
  if (evidenceDir) await regionShot(card, join(evidenceDir, "change-card-fold-after.png"));

  await pressAllow(card, "task");
  // The removal's card comes only after every issue was opened.
  const removalTitle = askTitle.removal(GITHUB_PLACE_MARKER, "octo/meterlab");
  const removal = await approval(page, removalTitle);
  expect(github.openedIssues()).toEqual(
    GITHUB_PLACE_CALLS.slice(0, 3).map(({ path, body }) => ({ path, body })),
  );
  expect(await titles(page)).not.toContain(changeTitle);
  const removalBody = cardBody(page, removalTitle);
  await expect(removalBody.locator("[data-miko-ask-facts]")).toContainText(
    INTEGRATION_ASK_WORDS.remove("issues/comments/1"),
  );
  // INF-18859's approved plan: the card says why it asks. A task's yes covers one
  // action, so this is the first time the task asks for a removal.
  await expect(removalBody.locator("[data-miko-ask-asks]")).toHaveText(m.allowWhyFirst());
  await expect(removalBody.locator("[data-miko-ask-still]")).toHaveText(
    `${INTEGRATION_ASK_WORDS.stillElse} ${INTEGRATION_ASK_WORDS.stillScreened}`,
  );
  if (evidenceDir) await regionShot(removal, join(evidenceDir, "removal-card-after.png"));
  await pressKey(
    removal.getByRole("button", { name: INTEGRATION_APPROVAL_WORDS.deny, exact: true }),
    "Enter",
  );
  await expect.poll(() => titles(page), { timeout: 30_000 }).not.toContain(removalTitle);
  expect(github.requests()).not.toContain(`DELETE ${GITHUB_PLACE_CALLS[3].path}`);
});
