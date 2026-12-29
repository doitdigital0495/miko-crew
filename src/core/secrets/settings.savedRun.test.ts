import { realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { secretName } from "@shared/secretNames";
import {
  decisionWords,
  SAVED_DECISION_WORDS,
  SECRET_APPROVAL_CARD_WORDS,
  SECRETS_WORDS,
} from "@shared/secrets";
import { describe, expect, it, vi } from "vitest";
import { deployRun, STAGING } from "../../../tests/helpers/deployRun";
import { fixture } from "../../../tests/helpers/settingsHome";
import { SECRET_REQUEST_LIFETIME_MS } from "./requests";

/**
 * The card's Always allow as it ships, saving the exact run (`settings.test.ts` holds the rest, with the
 * held wider approvals).
 */

describe("trusted Secrets settings", () => {
  it("Always allow runs the shown use now and saves it, under one confirmation", async () => {
    const f = fixture();
    const { run, cwd } = await deployRun(f);
    const first = await run("deploy-1", ["--staging"]);
    expect(first.state).toBe("waiting");
    const card = f.cards.at(-1);
    expect(card?.title).toBe(STAGING);
    // INF-4087's answer 5: refusal first. The default comes first here and the
    // footer draws it last, so the card reads Not now, Always allow, Allow for
    // this task, Only this time (INF-7339's plan, piece 4).
    expect(card?.actions.map((action) => action.label)).toEqual([
      SECRETS_WORDS.once,
      SECRETS_WORDS.deny,
      SECRETS_WORDS.always,
      SECRETS_WORDS.task,
    ]);
    expect(card?.actions.map((action) => action.variant)).toEqual([
      "primary",
      "ghost",
      "ghost",
      "ghost",
    ]);
    expect(card?.body).toContain(SECRET_APPROVAL_CARD_WORDS.reason("Deploy the site"));
    // The checked program's own path (the captain's review answer), not the request's word.
    const run1 = `${await realpath("/bin/sh")} deploy.sh --staging`;
    expect(card?.body).toContain(run1);
    expect(card?.body).toContain(cwd);

    const before = f.confirms();
    await f.click(SECRETS_WORDS.always);
    expect(f.confirms()).toBe(before + 1);
    await vi.waitFor(async () =>
      expect(
        (await f.settings.view()).uses.find((one) => one.request === first.request)?.state,
      ).toBe("completed"),
    );
    const view = await f.settings.view();
    expect(view.message).toBe(SECRET_APPROVAL_CARD_WORDS.allowed);
    expect(view.rules).toMatchObject([{ effect: "allow", secret: "website-staging", note: run1 }]);

    // The same run never asks again; a different one still does.
    const cards = f.cards.length;
    const again = await run("deploy-2", ["--staging"]);
    await vi.waitFor(async () =>
      expect(
        (await f.settings.view()).uses.find((one) => one.request === again.request)?.state,
      ).toBe("completed"),
    );
    expect(f.cards).toHaveLength(cards);
    expect(f.confirms()).toBe(before + 1);
    expect((await run("deploy-3", ["--production"])).state).toBe("waiting");

    // The page removes it with Remove; its question says what it removes, in the page's sentence,
    // naming the run the approval card showed.
    const shown = await f.settings.view();
    const saved = shown.rules[0];
    if (!saved) throw new Error("Always allow saved no decision");
    const removing = (await f.settings.action({ kind: "save-rules", rules: [] })).question;
    expect(removing?.about).toEqual({ kind: "rule", rule: saved.id });
    expect(removing?.title).toBe(SAVED_DECISION_WORDS.removeTitle);
    expect(removing?.lines).toContain(
      decisionWords(saved, secretName(shown.entries, saved.secret)),
    );
    expect(removing?.lines[0]).toContain(`to ${run1}.`);
    await f.answer(SAVED_DECISION_WORDS.removeConfirm);
    expect((await f.settings.view()).rules).toEqual([]);
    expect((await run("deploy-4", ["--staging"])).state).toBe("waiting");
  });

  // Review of INF-1690 piece 2: the decision was saved only after the run ended,
  // by when its confirmation could have expired. A run that outlasts it keeps the decision.
  it("Always allow saves the decision once the run starts, however long the run takes", async () => {
    const f = fixture();
    const { cwd } = await deployRun(f);
    const release = join(cwd, "release");
    const script = join(cwd, "long.sh");
    await writeFile(script, `while [ ! -e "${release}" ]; do sleep 0.05; done\n`);
    // The script loops until the release exists, so write it whatever happened.
    try {
      const long = await f.settings.commandFor({ task: "deploy-task" }).inject({
        id: "deploy-long",
        reason: "Deploy the website to staging and wait for it",
        cwd,
        argv: ["/bin/sh", script],
        env: { DEPLOY_TOKEN: "website-staging" },
      });
      await f.click(SECRETS_WORDS.always);
      const running = await f.settings.view();
      expect(running.uses.find((one) => one.request === long.request)?.state).toBe("executing");
      expect(running.message).toBe(SECRET_APPROVAL_CARD_WORDS.allowed);
      expect(running.rules).toMatchObject([
        {
          effect: "allow",
          secret: "website-staging",
          note: `${await realpath("/bin/sh")} long.sh`,
        },
      ]);
      f.advance(SECRET_REQUEST_LIFETIME_MS * 2);
      await writeFile(release, "");
      await vi.waitFor(async () =>
        expect(
          (await f.settings.view()).uses.find((one) => one.request === long.request)?.state,
        ).toBe("completed"),
      );
      expect((await f.settings.view()).rules).toHaveLength(1);
    } finally {
      await writeFile(release, "");
    }
  });

  it("Always allow saves nothing and runs nothing when confirmation fails", async () => {
    const f = fixture();
    const { run } = await deployRun(f);
    const first = await run("deploy-1", ["--staging"]);
    f.confirmation(false);
    await f.click(SECRETS_WORDS.always);
    const view = await f.settings.view();
    expect(view.uses.find((one) => one.request === first.request)?.state).toBe("waiting");
    expect(view.rules).toEqual([]);
    // The same card comes back, saying nothing was accepted.
    expect(f.cards.at(-1)?.title).toBe(STAGING);
  });
});
