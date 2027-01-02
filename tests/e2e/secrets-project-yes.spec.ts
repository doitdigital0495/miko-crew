import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { scratchDir } from "../helpers/scratchDirs";
import { askTitle, expectYeses, pressAllow } from "./allowMenu";
import { launchSecrets, type SecretsJourneyGlobal } from "./secretsHarness";
import { shownCard } from "./stack";
import { adoptProject } from "./workComputerSecrets";

/**
 * Intent: Miko Crew's rule that no yes covers a whole project
 * (docs/fork-brand.md, `widerApprovals`): the card of one task offers no For
 * this project, and after Allow for this task another task of the same project
 * asks for the same secret with a card of its own.
 * Data: one invented secret, one small project, a shell script that notes each
 * run, and disposable custody, whose confirmation stands in for the person's.
 * Completion signal: the yeses the menu offers, which runs the script noted
 * and the card shown.
 * Prerequisites: Electron and the built renderer. No account, native store or network.
 */

const TOKEN = "invented-project-yes-token";
const ENTRY = { ref: "release-upload", label: "Release upload key", environment: "" };
const PROJECT = "Harbor-site";
const FIRST = "Publish the news page";
const SECOND = "Upload the photo set";

test("a yes on one task's card lets no other task of its project run", async () => {
  test.setTimeout(120_000);
  const cwd = realpathSync(scratchDir("secrets-project-yes-"));
  const ran = join(cwd, "ran");
  writeFileSync(join(cwd, "upload.sh"), `[ "$KEY" = '${TOKEN}' ] && echo "$1" >> '${ran}'\n`);
  const runs = () => (existsSync(ran) ? readFileSync(ran, "utf8").trim().split("\n").sort() : []);

  const launched = await launchSecrets();
  /** One run of the script from a task, as its crewmate's tool asks it; answers its receipt's state. */
  const run = (title: string, repoId: string, name: string) =>
    launched.app.evaluate(
      (_electron, { ref, title, repoId, name, cwd }) =>
        (globalThis as SecretsJourneyGlobal).secretsJourney.onTurn(async ({ services }) => {
          const task = `project-yes-${name}`;
          services.tasks.create({ id: task, title, prompt: title, repoId });
          const receipt = await services.secrets.commandFor({ task }).inject({
            id: task,
            reason: title,
            cwd,
            argv: ["/bin/sh", "upload.sh", name],
            env: { KEY: ref },
          });
          return receipt.state;
        }),
      { ref: ENTRY.ref, title, repoId, name, cwd },
    );
  const cardOf = (title: string) => shownCard(launched.page, askTitle.secret(title, ENTRY.label));

  try {
    await launched.app.evaluate(
      (_electron, entry) =>
        (globalThis as SecretsJourneyGlobal).secretsJourney.onTurn(async ({ services }) => {
          await services.secrets.put(entry);
        }),
      { ...ENTRY, value: TOKEN, expectedVersion: 0, expectedRevision: null },
    );
    const site = await adoptProject(launched.page, PROJECT);

    expect(await run(FIRST, site, "n1")).toBe("waiting");
    await expectYeses(cardOf(FIRST), ["once", "task", "always"]);
    await pressAllow(cardOf(FIRST), "task");
    await expect.poll(runs, { timeout: 30_000 }).toEqual(["n1"]);

    expect(await run(SECOND, site, "n2")).toBe("waiting");
    await expect(cardOf(SECOND)).toBeVisible();
    expect(runs()).toEqual(["n1"]);
  } finally {
    await launched.close();
  }
});
