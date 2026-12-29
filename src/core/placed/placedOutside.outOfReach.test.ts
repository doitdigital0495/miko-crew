import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Card } from "@shared/cards";
import { NOTICE_ACCEPTED } from "@shared/integrations";
import { RUNS_ON_THIS_MAC } from "@shared/repos";
import { SECRET_APPROVAL_CARD_WORDS, SECRETS_WORDS } from "@shared/secrets";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { bundleAxiProcess } from "../../../tests/helpers/axiProcessBundle";
import { deferred } from "../../../tests/helpers/deferred";
import { disposableCustody } from "../../../tests/helpers/disposableCustody";
import { startGoogleStandIn } from "../../../tests/helpers/googleStandIn";
import { allowIntegrationReads } from "../../../tests/helpers/integrationApprovals";
import {
  LENA,
  onlyFixtureTools,
  REASON,
  shellCommand,
} from "../../../tests/helpers/placedOutsideSetup";
import {
  adoptHere,
  computerAccount,
  gitProject,
  MODEL,
  model,
  PROVIDER,
  placedWorldHooks,
  stops,
  world,
} from "../../../tests/helpers/placedWorld";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { SECRETS_COMMAND } from "../secrets/commandWords";
import { SecretHandoffs } from "../secrets/handoffs";
import { ProtectedSecrets } from "../secrets/protected";
import { SecretsSettings } from "../secrets/settings";

/**
 * A task's computer out of reach (`placedOutside.test.ts` holds the rest): a secret use asked there, and a
 * saved attachment a task left there.
 */

// Integration budget (docs/test-cohorts.md), as `placedOutside.test.ts` sets it, for the same work.
vi.setConfig({ testTimeout: 10_000 });

// On a Mac the product runs every git below the UI (`taskpolicy -c
// utility`, utilityQos.ts), where it yields to every busier process. A case
// here runs up to about a hundred gits one after another, so on a Mac
// loaded by other runs it waited on that load rather than its own work and
// ran past its budget. This file is about placed tasks, not that clamp
// (utilityQos.test.ts holds it), so its git runs as on a Mac without
// taskpolicy, at this run's own priority (tests/helpers/unclampedQos.ts).
vi.mock("../utilityQos", async (importOriginal) =>
  (await import("../../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

// These cases never move the home's clock on.
const now = () => Date.now();
placedWorldHooks({ now, reset: () => {} });

describe("the Secrets command on a computer that runs work", () => {
  let entry: string;
  beforeAll(async () => {
    entry = await bundleAxiProcess();
  }, 60_000);
  beforeEach(onlyFixtureTools);

  // Intent: INA-451, a use asked there "starts its program whenever the
  // captain approves it, or the card says it can no longer start". The
  // computer's call for the values waited here when its connection closed, and
  // the Allow gave them to it: the use read as under way with nobody told. An
  // Allow pressed as that computer came back did the same, until the home had
  // read that it started again. A restart read once the use had started but
  // before its values were offered left them waiting for a take that could
  // no longer come, so `held` pins that order rather than leaving it to speed.
  it.each([
    { pressed: "while its computer is out of reach", back: false, held: false },
    {
      pressed: "as its computer comes back, before its restart is read here",
      back: true,
      held: false,
    },
    {
      pressed: "as its computer comes back, its restart read here before the values are offered",
      back: true,
      held: true,
    },
  ])(
    "gives an allowed use's values to no call from a closed connection, pressed $pressed, and says it can no longer start",
    async ({ back, held }) => {
      // The use has started and its values are about to be offered to that computer.
      const offering = deferred<void>();
      if (held) {
        const hand = SecretHandoffs.prototype.hand;
        const offer = vi.spyOn(SecretHandoffs.prototype, "hand");
        offer.mockImplementation(async function (this: SecretHandoffs, ...values) {
          await offering.promise;
          return hand.apply(this, values);
        });
        stops.push(() => offer.mockRestore());
      }
      const raised: Omit<Card, "author" | "priority" | "status" | "createdAt">[] = [];
      const settings = new SecretsSettings({
        open: (initialize) =>
          ProtectedSecrets.open({
            dir: scratchDir("miko-crew-placed-secret-out-of-reach-"),
            custody: disposableCustody(),
            initialize,
            environment: () => ({}),
            now,
            authentication: { available: async () => true, confirm: async () => true },
          }),
        raise: (card) => {
          raised.push(card);
        },
        withdraw: () => {},
        changed: () => {},
        now,
      });
      await settings.put({
        ref: "staging-db",
        label: "Staging database password",
        value: "invented-staging-database-password",
        expectedVersion: 0,
        expectedRevision: null,
        environment: "Staging",
      });
      const gone = vi.spyOn(settings, "elsewhereGone");
      const take = vi.spyOn(settings, "take");
      const at = await world(undefined, {
        jobs: true,
        taskChannel: entry,
        secretRuns: true,
        secrets: {
          forTask: (task) => settings.commandFor({ task }),
          elsewhere: (task) => ({
            use: (computer, input) => settings.elsewhere({ task, computer }, input),
            take: (computer, request, call, inReach) =>
              settings.take({ task, computer }, request, call, inReach),
            gone: (computer) => settings.elsewhereGone({ task, computer: computer.id }),
          }),
        },
      });
      model([
        {
          tools: [
            shellCommand(
              `${SECRETS_COMMAND} inject --env '{"DATABASE_PASSWORD":"staging-db"}' --reason 'Run the staging migration' --id migrate-staging -- /bin/sh -c 'exit 0'`,
            ),
          ],
        },
        { text: "Asked to run the staging migration." },
      ]);
      await at.start("t-away");
      await expect.poll(() => take.mock.calls.length).toBe(1);
      await at.stopComputer();
      const { devices } = at.home();
      await expect.poll(() => devices.inReach(at.deviceId)).toBe(false);
      // What that computer holds is how the home learns that it started again.
      const restartRead = deferred<void>();
      const ask = devices.ask.bind(devices);
      vi.spyOn(devices, "ask").mockImplementation(async (deviceId, channel, args) => {
        if (channel === "miko:session:roster") await restartRead.promise;
        return ask(deviceId, channel, args);
      });
      if (back) {
        await at.restartComputer();
        await expect.poll(() => devices.inReach(at.deviceId)).toBe(true);
      }

      const allow = raised
        .at(-1)
        ?.actions.find(({ label }) => label === SECRETS_WORDS.once)?.effect;
      if (allow?.kind !== "host" || !allow.arg) throw new Error("No Allow on the card.");
      const allowed = settings.decide(allow.arg);
      const states = async () => (await settings.view()).history.map(({ state }) => state);
      await expect.poll(states).toEqual(["executing"]);

      // That computer starts again and follows nothing from before, which ends a use it never collected unsent.
      if (!back) await at.restartComputer();
      restartRead.resolve();
      if (held) {
        await expect.poll(() => gone.mock.calls.length).toBeGreaterThan(0);
        offering.resolve();
      }
      await allowed;
      expect(await states()).toEqual(["unavailable"]);
      await expect
        .poll(() => raised.at(-1)?.title)
        .toBe(SECRET_APPROVAL_CARD_WORDS.notStartedTitle);
    },
  );
});

describe("Google content on a computer that runs work", () => {
  // INA-559: "When a task moved off a computer that was out of reach, a file from outside left in
  // its hand-over folder there is also deleted once it is due or the person deletes outside content."
  it("deletes an attachment a task left on a computer it moved off while out of reach once that computer is back, and nothing else it left there", async () => {
    const google = await startGoogleStandIn();
    stops.push(() => google.close());
    const project = await gitProject();
    const at = await world(() => project.forge(Buffer.from("")), {
      runsHere: true,
      signedInTo: [computerAccount("acct_placed_there", PROVIDER)],
      served: [{ accountId: "acct_placed_there", models: [{ provider: PROVIDER, id: MODEL }] }],
      google: { base: google.base },
    });
    const home = at.home();
    const { integrations, outsideData } = home;
    if (!integrations || !outsideData) throw new Error("The home composes Google here.");
    await integrations.signIn("google", NOTICE_ACCEPTED);
    allowIntegrationReads(integrations);
    const { repo } = await adoptHere(home.repos, project.home);
    model([{ text: "Started on the invoice." }]);
    await at.start("t-left", "File Lena's invoice.", repo.id);
    await expect.poll(() => home.tasks.get("t-left")?.activity).toBe("idle");
    const work = at.folders("t-left").work;
    await expect.poll(() => home.tasks.get("t-left")?.shape?.home_copy?.sha).toBeDefined();
    const pdf = randomBytes(2_048);
    const id = google.deliver({
      ...LENA,
      attachment: {
        name: "invoice-2214.pdf",
        type: "application/pdf",
        size: pdf.length,
        bytes: pdf,
      },
    });
    await integrations
      .forTask("t-left")
      .call("Google", "save_attachment", { id, part: "1" }, undefined, REASON);
    const handover = join(at.folders("t-left").temp, "handover");
    const saved = () => readdirSync(handover).filter((name) => name.endsWith("invoice-2214.pdf"));
    expect(saved()).toHaveLength(1);
    writeFileSync(join(handover, "mine.txt"), "the captain's own note\n");
    writeFileSync(join(work, "notes.txt"), "still thinking\n");

    await home.drop();
    await expect.poll(() => home.devices.inReach(at.deviceId)).toBe(false);
    expect(
      await home.supervisor.moves.requestComputerMove(
        "t-left",
        RUNS_ON_THIS_MAC,
        "captain",
        [],
        true,
      ),
    ).toMatchObject({ ok: true });
    await expect.poll(() => home.tasks.get("t-left")?.shape?.computer_move).toBeUndefined();
    await expect.poll(() => home.tasks.get("t-left")?.activity).toBe("idle");

    expect(await outsideData.deleteNow()).toEqual({
      conversations: 0,
      waiting: 0,
      elsewhere: [{ computer: "Mac mini", conversations: 1, until: "reach" }],
    });
    expect(saved()).toHaveLength(1);

    await home.listen();
    await expect.poll(() => home.tasks.get("t-left")?.shape?.away_copies?.[0]?.kept).toBeDefined();
    await outsideData.sweep();
    expect(readdirSync(handover)).toEqual(["mine.txt"]);
    expect(readFileSync(join(work, "notes.txt"), "utf8")).toBe("still thinking\n");
    expect(await outsideData.deleteNow()).toEqual({ conversations: 0, waiting: 0 });
  });
});
