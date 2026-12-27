import { generateKeyPairSync, sign } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { SECRET_DEVICE_WORDS, SECRETS_WORDS } from "@shared/secrets";
import { describe, expect, it, vi } from "vitest";
import { asAView } from "../askedFromAView";
import { type RowsDecisionKind, rowsDecisionMessage } from "./approvals";
import type { Rule } from "./authority";
import { canonical, sha256 } from "./custody";
import { SIGNED_SECRET_SETTINGS } from "./fromAWindow";
import { httpSecretBroker } from "./httpBroker";
import type { SecretUseConsent } from "./requesters";
import {
  ask,
  cardOfUse,
  DEVICE,
  type Fixture,
  fixture,
  type ScriptFolder,
  scriptFolder,
} from "./settingsTestKit";

// Intent: the first mate's decisions C1, C2, C3, C9 and C10 for taking in
// upstream's updates: every approval keeps the meaning it has in Miko Crew.
// Always allow is this exact run, Allow for this task is this program with
// these secrets until Miko Crew stops, a paired computer decides nothing
// lasting, no secret is set to Always allowed, and an Allow approves no other
// action. `widerApprovals` is the test-only switch to upstream's wider
// meaning; here nothing sets it.

const REF = "release-key";
const OTHER = "other-key";

async function home(joined: Parameters<typeof fixture>[0] = {}) {
  const f = fixture(joined);
  await f.put(REF);
  await f.put(OTHER);
  return { f, w: await scriptFolder() };
}

/** What the crew's pre-check answers for a run now: nothing runs and no card is raised. */
function check(f: Fixture, w: ScriptFolder, task: string, argv: string[], refs = [REF]) {
  const env = Object.fromEntries(refs.map((ref, i) => [i === 0 ? "KEY" : `KEY_${i}`, ref]));
  return f.settings.commandFor({ task }).check({ cwd: w.cwd, argv, env });
}

async function press(f: Fixture, label: string, request: string) {
  await f.click(
    label,
    f.up().find((card) => card.id === `card-secrets-use-${request}`),
  );
  await f.ended(request);
}

async function save(f: Fixture, rules: Rule[], alwaysAllowed?: string[]) {
  const owner = f.owner();
  const authority = owner.authority();
  if (!authority) throw new Error("No authority.");
  const proposal = owner.proposeAuthority({
    rules,
    devices: authority.devices,
    ...(alwaysAllowed ? { alwaysAllowed } : {}),
  });
  if (!proposal) throw new Error("No proposal.");
  const proof = await owner.confirmAuthority(proposal.digest, Date.now() + 60_000, "Save");
  return owner.saveAuthority(proposal.authority, proof);
}

describe("Always allow keeps to this exact run", () => {
  it("saves only this secret for this exact run and leaves the other saved Ask", async () => {
    const { f, w } = await home();
    await f.settings.view();
    const unrelated: Rule = { id: "ask-other", effect: "ask", secret: OTHER };
    const elsewhere: Rule = {
      id: "ask-run",
      effect: "ask",
      secret: REF,
      operation: sha256("another-run"),
    };
    expect(await save(f, [unrelated, elsewhere])).toBe("stored");
    const run = ["/bin/sh", w.script, "--a"];
    const asked = await ask(f, w, "task-a", "a", run);
    await press(f, SECRETS_WORDS.always, asked.request);

    const authority = f.owner().authority();
    expect(authority?.alwaysAllowed).toBeUndefined();
    expect(authority?.rules).toEqual([
      unrelated,
      elsewhere,
      expect.objectContaining({ effect: "allow", secret: REF }),
    ]);
    expect(await check(f, w, "task-a", run)).toMatchObject({ decision: "allow" });
    // As in Miko Crew, the saved exact run is any task's.
    expect(await check(f, w, "task-b", run)).toMatchObject({ decision: "allow" });
    for (const other of [
      ["/bin/bash", w.script, "--a"],
      ["/bin/sh", w.script, "--b"],
    ])
      expect(await check(f, w, "task-a", other)).toMatchObject({ decision: "ask" });
    expect(await check(f, w, "task-a", run, [OTHER])).toMatchObject({ decision: "ask" });
    expect(await check(f, w, "task-a", run, [REF, OTHER])).toMatchObject({ decision: "ask" });
  });
});

describe("Allow for this task keeps to this program and these secrets, until Miko Crew stops", () => {
  it("asks for another program or secret, and again after a restart", async () => {
    const { f, w } = await home();
    const run = ["/bin/sh", w.script, "--a"];
    const asked = await ask(f, w, "task-a", "a", run);
    await press(f, SECRETS_WORDS.task, asked.request);

    const covered = { decision: "allow", allowedBy: "task" };
    expect(await check(f, w, "task-a", ["/bin/sh", w.script, "--b"])).toMatchObject(covered);
    expect(await check(f, w, "task-a", ["/bin/bash", w.script, "--a"])).toMatchObject({
      decision: "ask",
    });
    expect(await check(f, w, "task-a", run, [OTHER])).toMatchObject({ decision: "ask" });
    expect(await check(f, w, "task-a", run, [REF, OTHER])).toMatchObject({ decision: "ask" });
    expect(await check(f, w, "task-b", run)).toMatchObject({ decision: "ask" });

    await f.restart();
    expect(await check(f, w, "task-a", run)).toMatchObject({ decision: "ask" });
  });
});

describe("no secret is set to Always allowed", () => {
  it("draws no switch and refuses the write from a window, a new secret and the owner", async () => {
    const { f } = await home();
    expect((await f.settings.view()).alwaysAllowed).toBeUndefined();
    const before = f.confirms();
    for (const window of [undefined, "paired-mac"]) {
      const answered = await asAView(() => f.settings.action({ kind: "always-on", ref: REF }), {
        view: window,
        changes: [SIGNED_SECRET_SETTINGS],
      });
      expect(answered.question).toBeNull();
    }
    await f.settings.put({
      ref: "new-key",
      label: "New key",
      value: "invented-new-key",
      expectedVersion: 0,
      expectedRevision: null,
      environment: "",
      alwaysAllowed: true,
    });
    expect(f.confirms()).toBe(before);
    expect(await save(f, [], [REF])).toBe("refused");
    expect(f.owner().authority()?.alwaysAllowed).toBeUndefined();
  });
});

async function pairedMac(f: Fixture) {
  const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const view = "paired-mac";
  await asAView(
    () =>
      f.settings.enroll({
        device: DEVICE,
        label: "Planning Mac",
        key: keys.publicKey.export({ format: "der", type: "spki" }).toString("base64"),
      }),
    { view, changes: [SIGNED_SECRET_SETTINGS] },
  );
  await f.click(
    SECRET_DEVICE_WORDS.confirm,
    f.up().find((card) => card.actions.some(({ label }) => label === SECRET_DEVICE_WORDS.confirm)),
  );
  const from = <T>(work: () => T) => asAView(work, { view, changes: [SIGNED_SECRET_SETTINGS] });
  /** A decision the Mac signs for one waiting use, whatever the card offers. */
  const decide = (request: string, kind: RowsDecisionKind) =>
    from(async () => {
      const approvals = await f.settings.approvals(DEVICE);
      const row = approvals.waiting.find((one) => one.request === request);
      const card = f.up().find((one) => one.id === cardOfUse(f));
      if (!approvals.home || !approvals.device || !row?.nonce || !card)
        throw new Error("Nothing to sign.");
      const uses = [{ request, digest: row.digest, nonce: row.nonce, expires: row.expires }];
      const signature = sign(
        "sha256",
        Buffer.from(
          rowsDecisionMessage({
            home: approvals.home,
            device: DEVICE,
            generation: approvals.device.generation,
            uses,
            ...(kind === "once" ? {} : { kind }),
          }),
        ),
        keys.privateKey,
      ).toString("base64");
      // A crafted press may name any pass the card holds.
      return f.settings.decideRemotely({
        kind: "allow-rows",
        card: card.id,
        pass:
          (
            card.actions.find(({ id }) => id.startsWith(`allow-${kind}:`)) ??
            card.actions.find(({ id }) => id.startsWith("allow-once:"))
          )?.id ?? "",
        device: DEVICE,
        generation: approvals.device.generation,
        uses: [{ request, nonce: row.nonce }],
        refused: [],
        signature,
        ...(kind === "once" ? {} : { allows: kind }),
      });
    });
  return { decide };
}

/** A service read a task asks for, the one kind of use a ten-minute read covers. */
async function read(f: Fixture, task: string) {
  await f.settings.view();
  f.settings.registerBroker(
    httpSecretBroker({
      id: "calendar",
      label: "Calendar",
      resolve: () => ({
        url: "https://example.invalid/events",
        method: "GET",
        credentials: { token: { ref: REF, delivery: { kind: "header", name: "authorization" } } },
        operation: "Read events",
        read: true,
        result: "Events",
      }),
      send: async () => new Response("{}"),
    }),
  );
  return f.settings.broker(
    { id: "read", reason: "Read the events", broker: "calendar", input: {} },
    task,
  );
}

describe("a paired computer decides nothing lasting", () => {
  for (const kind of ["always", "short"] as const)
    it(`has its signed ${kind} decision refused by the home`, async () => {
      const { f, w } = await home({
        joined: { approvingMac: () => true, approvingComputer: () => true },
      });
      const mac = await pairedMac(f);
      const asked =
        kind === "short"
          ? await read(f, "task-a")
          : await ask(f, w, "task-a", "a", ["/bin/sh", w.script, "--a"]);
      expect(await mac.decide(asked.request, kind)).toEqual({ state: "waiting" });
      expect(await f.state(asked.request)).toBe("waiting");
      const owner = f.owner();
      expect(owner.authority()?.alwaysAllowed).toBeUndefined();
      expect(owner.readPermissions()).toEqual([]);
      expect(await w.ran()).toEqual([]);
    });
});

describe("approvals saved before the update", () => {
  it("keeps a Miko Crew exact-run record's scope and reads nothing wide from upstream's records", async () => {
    let wider = true;
    const { f, w } = await home({
      get widerApprovals() {
        return wider;
      },
    });
    const run = ["/bin/sh", w.script, "--a"];
    // Upstream's any-program task allowance, saved on disk by a wider build.
    const forTask = await ask(f, w, "task-a", "a", run);
    await press(f, SECRETS_WORDS.task, forTask.request);
    // The record Miko Crew's card wrote: an Allow on the digest of the checked facts.
    const other = ["/bin/sh", w.script, "--other"];
    const waiting = await ask(f, w, "task-b", "b", other, OTHER);
    const facts = f.owner().describe(waiting.request)?.facts;
    if (!facts) throw new Error("No waiting use.");
    const miko: Rule = {
      id: "0b6a3f0e-5d9c-4f4a-9a57-0f6f1a1c2d3e",
      effect: "allow",
      secret: OTHER,
      operation: sha256(canonical(facts)),
      note: other.join(" "),
    };
    expect(await save(f, [miko], [REF])).toBe("stored");
    const savedUses = join(f.dir, "task-uses.json");
    const before = await readFile(savedUses, "utf8");

    wider = false;
    await f.restart();
    expect(f.owner().authority()).toMatchObject({ rules: [miko], alwaysAllowed: [REF] });
    expect(await check(f, w, "task-b", other, [OTHER])).toMatchObject({ decision: "allow" });
    expect(await check(f, w, "task-b", run, [OTHER])).toMatchObject({ decision: "ask" });
    expect(await check(f, w, "task-a", run)).toMatchObject({ decision: "ask" });
    expect(await check(f, w, "task-c", ["/bin/bash", w.script])).toMatchObject({
      decision: "ask",
    });
    // Both of the person's records are still there, unchanged, after later writes.
    const later = await ask(f, w, "task-a", "c", run);
    await press(f, SECRETS_WORDS.task, later.request);
    expect(await readFile(savedUses, "utf8")).toBe(before);
    expect(f.owner().authority()).toMatchObject({ rules: [miko], alwaysAllowed: [REF] });
  });
});

describe("an Allow approves no other action", () => {
  it("hands the started task no consent for a check its reason names", async () => {
    const consents: (SecretUseConsent | undefined)[] = [];
    const { f, w } = await home({
      joined: { started: (_task, _request, consent) => void consents.push(consent) },
    });
    const asked = await ask(f, w, "task-a", "a", ["/bin/sh", w.script, "--a"]);
    await press(f, SECRETS_WORDS.once, asked.request);
    await vi.waitFor(() => expect(consents).toEqual([undefined]));
  });
});
