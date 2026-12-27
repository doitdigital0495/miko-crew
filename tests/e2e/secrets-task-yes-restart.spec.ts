import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { SECRETS_WORDS } from "../../src/shared/secrets";
import { scratchDir } from "../helpers/scratchDirs";
import type { LaunchedApp } from "./launch";
import { programTitle, SH, TOKEN } from "./secretsFixtures";
import { launchSecrets, type SecretsJourneyGlobal } from "./secretsHarness";
import { shownCard } from "./stack";
import { pressKey } from "./windowKeys";

/**
 * Intent: Miko Crew's rule that Allow for this task covers the named program
 * with exactly those secrets and ends at a restart (docs/fork-brand.md,
 * `widerApprovals`): after Miko Crew quits and starts again, the task's next
 * run asks again.
 * Data: one invented secret, one task, a shell script that notes each run, and
 * the disposable custody carried across the relaunch as the computer's
 * password store is; its confirmation stands in for the person's.
 * Completion signal: which runs the script noted, the confirmation count, and
 * the card shown.
 * Prerequisites: Electron and the built renderer. No account, native store or network.
 */

const ENTRY = { ref: "release-upload", label: "Release upload key", environment: "" };
const TASK = { id: "restart-series", title: "Upload the release builds" };

test("Allow for this task ends at a restart, so the task's next run asks again", async () => {
  test.setTimeout(240_000);
  const cwd = realpathSync(scratchDir("secrets-task-yes-restart-"));
  const ran = join(cwd, "ran");
  writeFileSync(join(cwd, "upload.sh"), `[ "$KEY" = '${TOKEN}' ] && echo "$1" >> '${ran}'\n`);
  const runs = () => (existsSync(ran) ? readFileSync(ran, "utf8").trim().split("\n") : []);

  let launched: LaunchedApp = await launchSecrets();
  let open = true;
  const { userDataDir, homeDir } = launched;

  /** One run of the script from the task, as its crewmate's tool asks it; answers its receipt's state. */
  const run = (n: number) =>
    launched.app.evaluate(
      (_electron, { ref, task, n, cwd }) =>
        (globalThis as SecretsJourneyGlobal).secretsJourney.onTurn(async ({ services }) => {
          const receipt = await services.secrets.commandFor({ task }).inject({
            id: `${task}-${n}`,
            reason: "Upload one release build",
            cwd,
            argv: ["/bin/sh", "upload.sh", `--build-${n}`],
            env: { KEY: ref },
          });
          return receipt.state;
        }),
      { ref: ENTRY.ref, task: TASK.id, n, cwd },
    );
  const confirmations = () =>
    launched.app.evaluate(() => (globalThis as SecretsJourneyGlobal).secretsJourney.confirmations);
  const useCard = () => shownCard(launched.page, programTitle([ENTRY], SH));
  /** Quits and starts the app again with the same password store. */
  const restart = async () => {
    const slots = await launched.app.evaluate(() =>
      [...(globalThis as SecretsJourneyGlobal).secretsJourney.custody.slots].map(
        ([slot, bytes]) => [slot, bytes.toString("base64")] as const,
      ),
    );
    open = false;
    expect(await launched.close()).toBe("quit");
    launched = await launchSecrets({
      userDataDir,
      homeDir,
      leftCustody: new Map(slots.map(([slot, bytes]) => [slot, Buffer.from(bytes, "base64")])),
    });
    open = true;
  };

  try {
    await launched.app.evaluate(
      (_electron, { entry, task }) =>
        (globalThis as SecretsJourneyGlobal).secretsJourney.onTurn(async ({ services }) => {
          await services.secrets.put(entry);
          services.tasks.create({ ...task, prompt: task.title, repoId: null });
        }),
      { entry: { ...ENTRY, value: TOKEN, expectedVersion: 0, expectedRevision: null }, task: TASK },
    );

    await test.step("one press on the first run's card allows the task", async () => {
      expect(await run(1)).toBe("waiting");
      await pressKey(
        useCard().getByRole("button", { name: SECRETS_WORDS.task, exact: true }),
        "Enter",
      );
      await expect.poll(runs, { timeout: 30_000 }).toEqual(["--build-1"]);
      expect(await confirmations()).toBe(1);
    });

    await test.step("after a restart the next run asks again", async () => {
      await restart();
      expect(await run(2)).toBe("waiting");
      await expect(useCard()).toBeVisible();
      expect(runs()).toEqual(["--build-1"]);
    });
  } finally {
    if (open) await launched.close();
  }
});
