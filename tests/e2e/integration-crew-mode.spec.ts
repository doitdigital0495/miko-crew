import { expect, type Page, test } from "@playwright/test";
import type { ApprovalMode } from "@shared/approvalMode";
import { scratchDir } from "../helpers/scratchDirs";
import { savedWriteAsks } from "./apiWriteCases";
import { type GitHubStub, seedGitHubSignIn, startGitHubStub } from "./githubStub";
import { answerDecisionsWithJev, type JevStandIn, startJevStandIn } from "./jevStandIn";
import { type LaunchedApp, launchApp } from "./launch";
import { SPAWN_PROMPT_MARKER } from "./mockProvider";
import { promptInput } from "./prompt";
import {
  GITHUB_MODE_CALLS,
  GITHUB_MODE_MARKER,
  GITHUB_PLACE_REPORT_PREFIX,
  GITHUB_TOOL_MODE_MARKER,
  githubCrewMode,
  githubToolCrewMode,
} from "./scenarios/githubPlaceAllow";

/**
 * The crew's mode inside the one consent check (INF-8232's plan, part 6;
 * the captain's pick: "the mode works inside the one check; one card per
 * write"). A Pi crewmate reads one GitHub issue, then files one, each with
 * a bare integrations command, after the captain set both actions to
 * Always allow. Miko Crew does not pass that command through the action gate
 * (docs/fork-brand.md), so the gate stops it under Ask first and the reviewer
 * reads it under Automatic review. A write sent through the `github_write`
 * tool is kept for its own yes in both modes.
 */

let launched: LaunchedApp | undefined;
let github: GitHubStub | undefined;
let jev: JevStandIn | undefined;

test.afterEach(async () => {
  await launched?.close();
  await github?.close();
  await jev?.close();
  launched = undefined;
  github = undefined;
  jev = undefined;
});

const [READ, WRITE] = GITHUB_MODE_CALLS;
/** The app's approval cards for an integration's action, which this journey expects none of. */
const approvalCards = (page: Page) =>
  page.evaluate(async () =>
    (await window.mikocrew.cards.list())
      .filter((card) => card.id.startsWith("integration-ask-"))
      .map((card) => card.title),
  );

/** Launch with the GitHub sign-in, set the crew's mode, and Always allow both GitHub actions. */
async function start(
  mode: ApprovalMode,
  env: Record<string, string> = {},
  marker: string = GITHUB_MODE_MARKER,
) {
  const userDataDir = scratchDir("miko-crew-crew-mode-");
  seedGitHubSignIn(userDataDir);
  github = await startGitHubStub({ host: "github.com" });
  launched = await launchApp({
    withMockProvider: true,
    scenarios: [githubCrewMode, githubToolCrewMode],
    userDataDir,
    env: { ...github.env, ...env },
  });
  const { page } = launched;
  if (env.INFINITARY_JEV_URL) await answerDecisionsWithJev(page);
  await page.evaluate((picked) => window.mikocrew.settings.setCrewActions(picked), mode);
  const rules = await page.evaluate(async () => {
    const row = (await window.mikocrew.integrations.list()).integrations.find(
      (one) => one.name === "GitHub",
    );
    await window.mikocrew.integrations.rule(row?.id ?? "", "get_issue", true, row?.runsRevision);
    const after = (await window.mikocrew.integrations.list()).integrations.find(
      (one) => one.id === row?.id,
    );
    const view = await window.mikocrew.integrations.rule(
      row?.id ?? "",
      "create_issue",
      true,
      after?.runsRevision,
    );
    return view.integrations
      .find((one) => one.id === row?.id)
      ?.actions.map((action) => [action.name, action.rule]);
  });
  expect(rules).toEqual(
    expect.arrayContaining([
      ["get_issue", "allow"],
      ["create_issue", "allow"],
    ]),
  );
  const input = promptInput(page);
  await input.click();
  await input.fill(`${SPAWN_PROMPT_MARKER} ${marker}`);
  await input.press("Enter");
  return { ...launched, userDataDir };
}

/** The crewmate's task and its report, once the report holds `words`. */
async function reported(page: Page, marker: string, words: string) {
  const found = { id: "", outcome: "" };
  await expect
    .poll(
      async () => {
        Object.assign(
          found,
          await page.evaluate(
            async (part) => {
              const row = (await window.mikocrew.tasks.board()).tasks.find((task) =>
                task.title.includes(part),
              );
              const detail = row ? await window.mikocrew.tasks.detail(row.id) : undefined;
              return { id: row?.id ?? "", outcome: detail?.outcome ?? "" };
            },
            marker.slice(0, 30),
          ),
        );
        return found.outcome;
      },
      { timeout: 90_000 },
    )
    .toContain(words);
  return found;
}

// Miko Crew holds `INTEGRATIONS_COMMAND_PASSES_GATE` off (docs/fork-brand.md):
// a bare integrations command takes the action gate like any other command.
test("under Ask first a crewmate's bare integrations command stops at the action gate, read and change alike", async () => {
  test.setTimeout(240_000);
  const { page } = await start("ask");

  const { outcome } = await reported(page, GITHUB_MODE_MARKER, GITHUB_PLACE_REPORT_PREFIX);
  expect(github?.requests()).not.toContain(`GET ${READ.path}`);
  expect(github?.requests()).not.toContain(`POST ${WRITE.path}`);
  expect(await approvalCards(page)).toEqual([]);
  expect(outcome).toContain("action gate stopped this call");
});

test("under Automatic review the reviewer reads a crewmate's bare integrations commands, and its block stops them", async () => {
  test.setTimeout(240_000);
  jev = await startJevStandIn((id) => (id === "review" ? "block-data" : undefined));
  const { page } = await start("auto", { INFINITARY_JEV_URL: jev.url });

  await reported(page, GITHUB_MODE_MARKER, GITHUB_PLACE_REPORT_PREFIX);
  expect(github?.requests()).not.toContain(`GET ${READ.path}`);
  expect(github?.requests()).not.toContain(`POST ${WRITE.path}`);
  const reviewed = (jev?.asked ?? []).flatMap((one) =>
    one.id === "review" ? [String(one.state.action_input ?? "")] : [],
  );
  expect(reviewed.some((one) => one.includes(READ.path))).toBe(true);
});

// Miko Crew holds `KEPT_WRITES_USE_CONNECTION` off (docs/fork-brand.md): a kept
// write waits for its own yes, so no connection's approval card is raised for it.
for (const mode of ["ask", "auto"] as const) {
  test(`under ${mode === "ask" ? "Ask first" : "Automatic review"} a crewmate's github_write is kept, and the connection's Always allow sends nothing`, async () => {
    test.setTimeout(240_000);
    const env: Record<string, string> = {};
    if (mode === "auto") {
      jev = await startJevStandIn(() => undefined);
      env.INFINITARY_JEV_URL = jev.url;
    }
    const { page, userDataDir } = await start(mode, env, GITHUB_TOOL_MODE_MARKER);

    const { id, outcome } = await reported(page, GITHUB_TOOL_MODE_MARKER, "Kept as ask");
    expect(outcome).toContain("Kept as ask");
    expect(savedWriteAsks(userDataDir, id)).toEqual([
      expect.objectContaining({ method: WRITE.method, path: WRITE.path }),
    ]);
    expect(savedWriteAsks(userDataDir, id)[0]?.sentAt).toBeUndefined();
    expect(github?.requests()).not.toContain(`POST ${WRITE.path}`);
    expect(await approvalCards(page)).toEqual([]);
  });
}
