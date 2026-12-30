import { chmodSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Card } from "@shared/cards";
import { SECRETS_WORDS } from "@shared/secrets";
import { describe, expect, it, vi } from "vitest";
import { onePasswordHarness } from "../../../tests/helpers/onePasswordHarness";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { placedSecretUseAnswerSchema, placedSecretUseInputSchema } from "../../shared/workSecrets";
import { SecretUsesThere } from "../helper/secretUses";
import { hostEnv } from "../hostEnv";
import type { StandInOnePasswordData } from "../integrations/providers/onepassword/client";
import { withoutSourceReasons } from "./elsewhere";

// Intent: the crew finds any credential in the 1Password vaults the person
// shared, with no hand-made link, and every use still asks them as any protected
// secret does.

const TOKEN = "ops_standin_token_vault_search";
const GRAFANA = "grafana-value-3fb1c2";
const NOTE = "note-value-9ad0e4";
/** Shaped like a GitHub token: a title that is itself a key. */
const KEY_TITLE = `ghp_${"a1B2c3D4".repeat(5)}`;
const TASK = "task-search";
const CONNECTION = "c-op-test-1";

const data = (): StandInOnePasswordData => ({
  token: TOKEN,
  vaults: [
    {
      id: "v-shared",
      name: "Crew",
      items: [
        {
          id: "i-grafana",
          title: "Grafana",
          category: "ApiCredentials",
          fields: [
            { id: "credential", label: "credential", value: GRAFANA },
            { id: "f-note", label: "note", sectionId: "s1", sectionName: "Extra", value: NOTE },
          ],
        },
        {
          id: "i-key",
          title: KEY_TITLE,
          category: "Login",
          fields: [{ id: "password", label: "password", value: "login-value-77" }],
        },
      ],
    },
    {
      id: "v-private",
      name: "Private",
      items: [
        {
          id: "i-bank",
          title: "Bank",
          category: "Login",
          fields: [{ id: "password", label: "password", value: "bank-value-1" }],
        },
      ],
    },
  ],
});

async function setup(
  options: Pick<Parameters<typeof onePasswordHarness>[1] & object, "confirm" | "isPaused"> = {},
) {
  // Ahead of the real clock only by what a test lets pass: confirmations expire by it.
  let ahead = 0;
  const cards: Pick<Card, "id" | "body" | "actions">[] = [];
  const harness = onePasswordHarness(data(), {
    ...options,
    now: () => Date.now() + ahead,
    raise: (card) => {
      cards.push(card);
    },
  });
  const { binding, fixture } = harness;
  await binding.connect(Buffer.from(TOKEN));
  const command = harness.secrets.commandFor({ task: TASK });
  const find = (input: { words: string } | { item: string }) => {
    const search = harness.secrets.commandFor({ task: TASK }).find;
    if (!search) throw new Error("No search on this computer.");
    return search(input);
  };
  const share = (...vaults: string[]) => harness.secrets.action({ kind: "crew-vaults", vaults });
  const cwd = realpathSync(scratchDir("vault-search-cwd-"));
  const out = join(cwd, "got");
  const script = join(cwd, "use.sh");
  writeFileSync(script, `#!/bin/sh\nprintf %s "$TOKEN" > "${out}"\n`);
  chmodSync(script, 0o755);
  const run = { argv: [script], cwd };
  const inject = (id: string, ref: string) =>
    command.inject({ id, reason: "Check the dashboard", env: { TOKEN: ref }, ...run });
  const answer = async (which: "allow" | "deny") => {
    const card = cards.at(-1);
    const effect = card?.actions.find((action) =>
      which === "allow" ? action.label === SECRETS_WORDS.once : action.label === SECRETS_WORDS.deny,
    )?.effect;
    if (effect?.kind !== "host" || effect.op !== "secrets-decision" || !effect.arg)
      throw new Error(`No ${which} action on the card.`);
    await harness.secrets.decide(effect.arg, "card");
  };
  /** The one field's reference, as the crew reads it. */
  const grafana = async () => {
    const found = await find({ item: "i-grafana" });
    if (!("fields" in found)) throw new Error(`No fields: ${JSON.stringify(found)}`);
    const field = found.fields.find((one) => one.id === "credential");
    if (!field) throw new Error("No credential field.");
    return field.ref;
  };
  const links = async () =>
    (await harness.secrets.view()).entries
      .filter((entry) => entry.linked)
      .map((entry) => entry.ref);
  const state = async (request: string) => (await command.status(request))?.state;
  const rewrite = (change: (stand: StandInOnePasswordData) => void) => {
    const stand = data();
    change(stand);
    writeFileSync(fixture, JSON.stringify(stand));
  };
  return {
    ...harness,
    get secrets() {
      return harness.secrets;
    },
    command,
    find,
    share,
    inject,
    run,
    answer,
    grafana,
    links,
    state,
    rewrite,
    cards,
    out,
    check: (ref: string) => command.check({ env: { TOKEN: ref }, ...run }),
    later: (ms: number) => {
      ahead += ms;
    },
  };
}

/** The same task's Secrets on a computer that runs work, asking this home. */
function workComputer(t: Awaited<ReturnType<typeof setup>>) {
  const context = { task: TASK, computer: { id: "build-1", label: "Build Mac" } };
  let takes = 0;
  return new SecretUsesThere({
    home: {
      list: async () => [],
      use: async (input) =>
        placedSecretUseAnswerSchema.parse(
          await t.secrets.elsewhere(context, placedSecretUseInputSchema.parse(input)),
        ),
      take: (request) => t.secrets.take(context, request, `take-${++takes}`),
    },
    runsDir: scratchDir("vault-search-there-"),
    environment: hostEnv,
  });
}

/** Everything the app wrote under its own folders, as one text. */
function savedText(dir: string): string {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== "standin-op.json")
    .map((entry) => readFileSync(join(entry.parentPath, entry.name), "latin1"))
    .join("\n");
}

const names = (found: Awaited<ReturnType<Awaited<ReturnType<typeof setup>>["find"]>>) =>
  "items" in found ? found.items.map((item) => item.name).sort() : found;

describe("the crew's search of shared 1Password vaults", () => {
  it("finds nothing until the vault choice is confirmed, then only items of the chosen vaults", async () => {
    let allow = false;
    const t = await setup({ confirm: () => allow });
    expect(await t.find({ words: "grafana" })).toEqual({ problem: "off" });
    const unsaved = (await t.secrets.view()).crewVaults;
    expect(unsaved?.chosen).toBeUndefined();
    expect(unsaved?.vaults.map((vault) => vault.name)).toEqual(["Crew", "Private"]);

    await t.share("v-shared");
    expect(await t.find({ words: "grafana" })).toEqual({ problem: "off" });

    allow = true;
    await t.share("v-shared");
    expect((await t.secrets.view()).crewVaults?.chosen).toEqual(["v-shared"]);
    expect(await t.find({ words: "grafana crew" })).toEqual({
      items: [{ item: "i-grafana", name: "Grafana", vault: "Crew", kind: "ApiCredentials" }],
    });
    expect(names(await t.find({ words: "bank" }))).toEqual([]);
    expect(await t.find({ item: "i-bank" })).toEqual({ problem: "no-item" });
    // A title that is itself a key reaches no model.
    expect(JSON.stringify(await t.find({ words: "login" }))).not.toContain(KEY_TITLE);
    expect(JSON.stringify(await t.find({ words: "login" }))).toContain("[key hidden]");
  });

  it("shares nothing once the saved choice was altered outside the app", async () => {
    const t = await setup();
    await t.share("v-shared");
    const file = readdirSync(t.dir, { recursive: true, withFileTypes: true }).find(
      (entry) => entry.name === "authority.json",
    );
    if (!file) throw new Error("No sealed record.");
    const path = join(file.parentPath, file.name);
    const altered = readFileSync(path, "utf8").replace('"v-shared"', '"v-shared","v-private"');
    expect(altered).toContain("v-private");
    writeFileSync(path, altered);
    await t.restart();
    expect(await t.find({ words: "bank" })).toEqual({ problem: "off" });
  });

  it("answers a computer that runs work with the same names and references", async () => {
    const t = await setup();
    await t.share("v-shared");
    const there = workComputer(t);
    there.offerFind(true);
    expect(await there.find?.({ words: "grafana" })).toEqual(await t.find({ words: "grafana" }));
    expect(await there.find?.({ item: "i-grafana" })).toEqual(await t.find({ item: "i-grafana" }));
    // A home without the change is never asked.
    there.offerFind(false);
    expect(there.find).toBeUndefined();
  });

  it("runs a found field's use for a task on another computer once it is allowed there", async () => {
    const t = await setup();
    await t.share("v-shared");
    const there = workComputer(t);
    there.offerFind(true);
    const found = await there.find?.({ item: "i-grafana" });
    const ref = found && "fields" in found ? found.fields[0]?.ref : undefined;
    const asked = await there.inject({
      id: "placed-use",
      reason: "Check the dashboard",
      env: { TOKEN: ref ?? "" },
      ...t.run,
    });
    expect(asked.state).toBe("waiting");
    expect(t.cards.at(-1)?.body).toContain("Build Mac");
    await t.answer("allow");
    await vi.waitFor(async () =>
      expect((await there.status(asked.request))?.state).toBe("completed"),
    );
    expect(readFileSync(t.out, "utf8")).toBe(GRAFANA);
    expect(savedText(t.dir)).not.toContain(GRAFANA);
  });

  it("answers one item's field names and references, keeping no value and saving no name", async () => {
    const t = await setup();
    await t.share("v-shared");
    const found = await t.find({ item: "i-grafana" });
    expect(found).toMatchObject({
      item: { name: "Grafana", vault: "Crew" },
      fields: [
        { field: "credential", id: "credential" },
        { field: "note", id: "f-note", section: "Extra" },
      ],
    });
    expect(JSON.stringify(found)).not.toContain(GRAFANA);
    expect(JSON.stringify(found)).not.toContain(NOTE);
    const saved = savedText(t.dir);
    for (const unsaved of [GRAFANA, NOTE, "Grafana"]) expect(saved).not.toContain(unsaved);
    expect(await t.links()).toEqual([]);
  });

  it("reads names again after five minutes, or at once when nothing matches", async () => {
    const t = await setup();
    await t.share("v-shared");
    expect(names(await t.find({ words: "grafana" }))).toEqual(["Grafana"]);
    t.rewrite((stand) => {
      const items = stand.vaults[0]?.items;
      if (!items?.[0]) throw new Error("fixture item missing");
      items[0].title = "Loki";
    });
    // Kept names answer a search that matches them.
    expect(names(await t.find({ words: "grafana" }))).toEqual(["Grafana"]);
    t.later(1000);
    expect(names(await t.find({ words: "loki" }))).toEqual(["Loki"]);
    t.rewrite(() => {});
    expect(names(await t.find({ words: "loki" }))).toEqual(["Loki"]);
    t.later(5 * 60_000);
    expect(names(await t.find({ words: "grafana" }))).toEqual(["Grafana"]);
  });

  it("asks before a found field is used, names vault, item and field, and leaves no link when refused", async () => {
    const t = await setup();
    await t.share("v-shared");
    const ref = await t.grafana();
    expect(await t.check(ref)).toMatchObject({ decision: "ask" });
    expect(await t.links()).toEqual([]);

    const refused = await t.inject("use-1", ref);
    expect(refused.state).toBe("waiting");
    expect(t.cards.at(-1)?.body).toContain(
      "from 1Password: vault Crew, item Grafana, field credential",
    );
    await t.answer("deny");
    await vi.waitFor(async () => expect(await t.links()).toEqual([]));

    const found = await t.find({ item: "i-grafana" });
    const sectioned = "fields" in found ? found.fields.find((one) => one.section) : undefined;
    await t.inject("use-section", sectioned?.ref ?? "");
    expect(t.cards.at(-1)?.body).toContain("field Extra / note");
    await t.answer("deny");
    await vi.waitFor(async () => expect(await t.links()).toEqual([]));

    const allowed = await t.inject("use-2", ref);
    await t.answer("allow");
    await vi.waitFor(async () => expect(await t.state(allowed.request)).toBe("completed"));
    expect(readFileSync(t.out, "utf8")).toBe(GRAFANA);
    // A link whose value reached a program stays, listed like a hand-made one.
    expect(await t.links()).toEqual([ref]);
    expect(savedText(t.dir)).not.toContain(GRAFANA);
  });

  it("ends a waiting use of a found field and hides its names once its vault is unticked", async () => {
    const t = await setup();
    await t.share("v-shared");
    const ref = await t.grafana();
    const waiting = await t.inject("use-1", ref);
    await t.share("v-private");
    expect(await t.state(waiting.request)).not.toBe("waiting");
    expect(names(await t.find({ words: "grafana" }))).not.toContain("Grafana");
    await vi.waitFor(async () => expect(await t.links()).toEqual([]));
    // The reference the crew still holds names nothing now.
    expect(await t.check(ref)).toEqual({ problem: "secret" });
  });

  it("says the crew can no longer find items once every vault is unticked", async () => {
    const t = await setup();
    await t.share("v-shared");
    expect((await t.share()).message).toBe(
      "Saved. The crew can no longer find items in any vault.",
    );
  });

  it("answers nothing from a vault unticked while 1Password was answering", async () => {
    let release = () => {};
    const answering = new Promise<void>((resolve) => {
      release = resolve;
    });
    let answered = () => {};
    const read = new Promise<void>((resolve) => {
      answered = resolve;
    });
    const t = await setup();
    await t.share("v-shared");
    // 1Password has answered, and the answer has not yet reached the search.
    const browser = t.binding.linkedSource.browse;
    if (!browser) throw new Error("No browser.");
    const items = browser.items;
    browser.items = async (vault) => {
      const listed = await items(vault);
      answered();
      await answering;
      return listed;
    };
    const search = t.find({ words: "grafana" });
    await read;
    await t.share();
    release();
    expect(await search).toEqual({ problem: "off" });
  });

  it("searches the vaults 1Password lists when another shared one is gone", async () => {
    const t = await setup();
    await t.share("v-shared", "v-private");
    t.rewrite((stand) => {
      stand.vaults.shift();
    });
    expect(await t.find({ words: "bank" })).toEqual({
      items: [{ item: "i-bank", name: "Bank", vault: "Private", kind: "Login" }],
      unread: ["Crew"],
    });
    t.rewrite((stand) => {
      stand.vaults.length = 0;
    });
    t.later(5 * 60_000);
    expect(await t.find({ words: "bank" })).toEqual({ problem: "onepassword-unreachable" });
  });

  it("keeps a hand-made link working after its vault is unticked", async () => {
    const t = await setup();
    await t.share("v-shared");
    const linked = await t.secrets.putLink({
      label: "Grafana token",
      environment: "",
      target: {
        source: "onepassword",
        vaultId: "v-shared",
        vaultName: "Crew",
        itemId: "i-grafana",
        itemName: "Grafana",
        fieldId: "credential",
        fieldName: "credential",
      },
    });
    const ref = linked.saved?.ref ?? "";
    // A field already linked keeps its reference.
    expect(await t.grafana()).toBe(ref);
    await t.share();
    const use = await t.inject("use-1", ref);
    await t.answer("allow");
    await vi.waitFor(async () => expect(await t.state(use.request)).toBe("completed"));
    expect(readFileSync(t.out, "utf8")).toBe(GRAFANA);
  });

  it.each([
    ["limit", "onepassword-limit"],
    ["unreachable", "onepassword-unreachable"],
  ] as const)("says why nothing was read when 1Password answers %s", async (fail, reason) => {
    const t = await setup();
    await t.share("v-shared");
    const use = await t.inject("use-1", await t.grafana());
    t.rewrite((stand) => {
      stand.fail = fail;
    });
    await t.answer("allow");
    await vi.waitFor(async () => expect(await t.state(use.request)).toBe("unavailable"));
    expect(await t.command.status(use.request)).toMatchObject({ reason });
    expect(await t.find({ words: "nothing-matches" })).toEqual({ problem: reason });
  });

  it("gives the reason only to a computer that reads it", () => {
    const answer = {
      receipt: {
        request: "r1",
        state: "unavailable" as const,
        reason: "onepassword-limit" as const,
      },
    };
    expect(placedSecretUseAnswerSchema.parse(answer)).toEqual(answer);
    expect(withoutSourceReasons(answer)).toEqual({
      receipt: { request: "r1", state: "unavailable" },
    });
  });

  it("says the field is gone when the item was removed after the card came", async () => {
    const t = await setup();
    await t.share("v-shared");
    const use = await t.inject("use-1", await t.grafana());
    t.rewrite((stand) => {
      stand.vaults[0]?.items.shift();
    });
    await t.answer("allow");
    await vi.waitFor(async () => expect(await t.state(use.request)).toBe("unavailable"));
    expect(await t.command.status(use.request)).toMatchObject({ reason: "onepassword-gone" });
  });
});
