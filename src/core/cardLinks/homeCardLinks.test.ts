import type { Card } from "@shared/cards";
import { cardSchema } from "@shared/cards";
import { afterEach, expect, it, vi } from "vitest";
import { type AppDatabase, openInMemoryDatabase } from "../storage/db";
import { startHomeCardLinks } from "./homeCardLinks";

/**
 * Miko Crew sends nothing to a service of the project it was made from
 * (docs/fork-brand.md, "Service addresses and rollbacks"), so the build as shipped offers no
 * card link and makes no request.
 */
let db: AppDatabase | undefined;
afterEach(() => {
  vi.unstubAllGlobals();
  db?.close();
});

it("offers no card link and reaches no share service in the shipped build", async () => {
  const fetched = vi.fn(async () => new Response('{"open":true,"stable":true}'));
  vi.stubGlobal("fetch", fetched);
  db = openInMemoryDatabase();
  const card: Card = cardSchema.parse({
    id: "tax",
    status: "ready",
    author: "crewmate",
    priority: 10,
    title: "Round the tax once?",
    meta: "crewmate",
    body: "<p>The checkout rounds tax twice.</p>",
    actions: [{ id: "once", label: "Round once" }],
    createdAt: Date.parse("2026-12-10T18:00:00Z"),
    taskId: "9e2a781e",
  });
  const { cardLinks } = startHomeCardLinks({
    db,
    paths: {} as never,
    emit: () => {},
    policy: {
      current: () => ({ effective: { disableCardSharing: false } }),
      subscribe: () => () => {},
    } as never,
    tasks: { get: () => undefined } as never,
    card: () => card,
    ending: () => undefined,
    homeKey: () => "home",
    computerNames: () => [],
    version: "0.8.19-alpha.9009",
    created: () => {},
  });
  expect(cardLinks.view().disabled).toBe(true);
  expect(await cardLinks.cardState("tax")).toEqual({ shareable: false, closed: false });
  expect(fetched).not.toHaveBeenCalled();
});
