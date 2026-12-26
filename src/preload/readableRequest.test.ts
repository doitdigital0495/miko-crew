import { describe, expect, it } from "vitest";
import { z } from "zod";
import { readableRequest } from "./readableRequest";

// A card's Save shows its refusal in the file's row, as act and reply show theirs (INF-3757).
const channels = ["miko:cards:act", "miko:cards:reply", "miko:cards:save-file"] as const;
const FALLBACKS = {
  "miko:cards:act": /^Could not use this choice\. Please try again\.$/,
  "miko:cards:reply": /^Could not send this reply\. Please try again\.$/,
  "miko:cards:save-file": /^Could not save this file\. Please try again\.$/,
} as const;

for (const channel of channels) {
  describe(channel, () => {
    it("passes the acceptance receipt through unchanged", async () => {
      const receipt = { effect: { kind: "open", target: "settings" } };
      expect(await readableRequest(channel, async () => receipt)).toBe(receipt);
    });

    it.each(["Error", "TypeError"])(
      "keeps the refusal reason without Electron or %s syntax",
      async (name) => {
        await expect(
          readableRequest(channel, async () => {
            throw new Error(
              `Error invoking remote method '${channel}': ${name}: This card is closed.`,
            );
          }),
        ).rejects.toThrow(/^This card is closed\.$/);
      },
    );

    it("preserves an undecorated reason, including its line breaks and quoted words", async () => {
      const reason = 'Choose "Keep" instead.\nYour work has not been merged.';
      await expect(
        readableRequest(channel, async () => {
          throw new Error(reason);
        }),
      ).rejects.toThrow(reason);
    });

    it.each([
      null,
      {},
      new Error(""),
      new Error(`Error invoking remote method '${channel}': Error: `),
      new Error(`Error invoking remote method '${channel}': Error`),
      new Error(`Error invoking remote method '${channel}': TypeError`),
      new Error(`Error invoking remote method '${channel}': [object Object]`),
      new Error(`Error invoking remote method '${channel}': null`),
      new Error(`Error invoking remote method '${channel}': undefined`),
      new Error(
        `Error invoking remote method '${channel}': ZodError: [{ "message": "invalid input" }]`,
      ),
      z.string().safeParse(1).error,
      new Error("Error invoking remote method 'another-method': Error: failed"),
      new Error(
        `Error invoking remote method '${channel}': Error: No handler registered for '${channel}'`,
      ),
    ])("uses readable fallback for a failure with no usable reason (%s)", async (failure) => {
      await expect(
        readableRequest(channel, async () => {
          throw failure;
        }),
      ).rejects.toThrow(FALLBACKS[channel]);
    });
  });
}

const settingsCases = [
  ["miko:accounts:custom:review", "Could not review this server address"],
  ["miko:quota:refresh", "Could not refresh your plan's allowance"],
  ["miko:models:slots", "Could not load models"],
  ["miko:accounts:add", "Could not add this account"],
  ["miko:accounts:sign-in", "Could not sign in to this account"],
  ["miko:settings:routing:set", "Could not save routing"],
  ["miko:settings:firstmate-account:set", "Could not change Firstmate's account"],
  ["miko:settings:dictation:set", "Could not save dictation"],
  ["miko:settings:notifications:set", "Could not save notifications"],
  ["miko:presence:set", "Could not save start-at-login and dock settings"],
  ["miko:models:slots:set", "Could not save model slots"],
  ["miko:models:slots:reset", "Could not reset model slots"],
  ["miko:settings:decisions:set", "Could not save the decision model"],
  ["miko:decisions:key:set", "Could not save the decision model key"],
  ["miko:decisions:key:remove", "Could not remove the decision model key"],
  ["miko:retention:purge", "Purge did not complete"],
  ["miko:settings:firstmate-model:set", "Could not change Firstmate's model"],
  ["miko:settings:appearance:set", "Could not save this setting"],
  ["miko:settings:panels:set", "Could not change your panels"],
  ["miko:settings:sharing:set", "Could not change sharing"],
  ["miko:settings:sharing:ask", "Could not save your answer"],
  ["miko:settings:sharing:viewed", "Could not save your answer"],
  ["miko:accounts:list", "Could not read your accounts"],
  ["miko:accounts:rename", "Could not rename this account"],
  ["miko:accounts:pin", "Could not change which account crew work prefers"],
  ["miko:accounts:set-enabled", "Could not pause or resume this account"],
  ["miko:accounts:keep-going", "Could not change whether this account keeps going on credits"],
  ["miko:accounts:remove", "Could not disconnect this account"],
] as const;

for (const [channel, operation] of settingsCases) {
  describe(channel, () => {
    it("passes a successful response through unchanged", async () => {
      const result = { id: "acct_new", purgedTasks: 2 };
      expect(await readableRequest(channel, async () => result)).toBe(result);
    });

    it.each([
      "",
      `Error invoking remote method '${channel}': Error: `,
      `Error invoking remote method '${channel}': TypeError: `,
    ])("names the failed operation and preserves the useful reason (%s)", async (decoration) => {
      const reason = 'Try "Work" instead.\nThe service is unavailable.';
      await expect(
        readableRequest(channel, async () => {
          throw new Error(decoration + reason);
        }),
      ).rejects.toMatchObject({ message: `${operation}: ${reason}` });
    });

    it.each([
      undefined,
      "failed",
      {},
      new Error(""),
      new Error(`Error invoking remote method '${channel}': TypeError: `),
      new Error(`Error invoking remote method '${channel}': Error`),
      new Error(`Error invoking remote method '${channel}': TypeError`),
      new Error(`Error invoking remote method '${channel}': [object Object]`),
      new Error(`Error invoking remote method '${channel}': null`),
      new Error(`Error invoking remote method '${channel}': undefined`),
      new Error(`Error invoking remote method '${channel}': ZodError: invalid response`),
      z.string().safeParse(1).error,
      new Error("Error invoking remote method 'another-method': Error: failed"),
      new Error(`No handler registered for '${channel}'`),
    ])("falls back to the failed operation, not diagnostics (%s)", async (failure) => {
      await expect(
        readableRequest(channel, async () => {
          throw failure;
        }),
      ).rejects.toMatchObject({ message: `${operation}. Please try again.` });
    });
  });
}

// Outside report #508: Fetch from server showed Electron's wrapper around the address read's refusal.
describe("miko:accounts:custom:address", () => {
  const channel = "miko:accounts:custom:address";

  it("shows the refusal sentence alone, without Electron's wrapper", async () => {
    await expect(
      readableRequest(channel, async () => {
        throw new Error(
          `Error invoking remote method '${channel}': Error: devbox is out of reach, so nothing was sent.`,
        );
      }),
    ).rejects.toMatchObject({ message: "devbox is out of reach, so nothing was sent." });
  });

  it("falls back to Fetch's own failure words when no reason crossed", async () => {
    await expect(
      readableRequest(channel, async () => {
        throw new Error(`Error invoking remote method '${channel}': Error: `);
      }),
    ).rejects.toMatchObject({ message: "Could not reach this server." });
  });
});
