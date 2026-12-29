import { realpathSync } from "node:fs";
import { realpath, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { SECRET_APPROVAL_CARD_WORDS } from "@shared/secrets";
import { type fixture, INPUT } from "./settingsHome";

/** The deploy script run that the card's answers are tried on (settings.test.ts, settings.savedRun.test.ts). Tests only. */

// A `/bin/sh` script runs the real file behind /bin/sh (dash on Debian and
// Ubuntu), and the card names the program that runs.
export const SH = basename(realpathSync("/bin/sh"));

export async function deployRun(f: ReturnType<typeof fixture>) {
  await f.settings.put({
    ...INPUT,
    ref: "website-staging",
    label: "Website deployment",
    environment: "Staging",
  });
  const cwd = await realpath(f.dir);
  const script = join(cwd, "deploy.sh");
  await writeFile(script, 'test -n "$DEPLOY_TOKEN"\n');
  const command = f.settings.commandFor({ task: "deploy-task" });
  const run = (id: string, args: string[] = []) =>
    command.inject({
      id,
      reason: "Deploy the website to staging and check it",
      cwd,
      argv: ["/bin/sh", script, ...args],
      env: { DEPLOY_TOKEN: "website-staging" },
    });
  return { run, cwd };
}
export const STAGING = SECRET_APPROVAL_CARD_WORDS.titleProgram(["Website deployment"], SH);
