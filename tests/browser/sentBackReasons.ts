import type { BatchSendBackFact } from "@shared/batches";
import type { Card } from "@shared/cards";
import { expect } from "vitest";
import { fakeBridge } from "./bridge";
import { seededHome } from "./freshHome";
import { answerStack, bodyDrawn, inFrameTitled, stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

const TITLE = "The meter test reads after the write";
export const LINES = { added: 12, deleted: 3 };
export const SENT_BACK: BatchSendBackFact = {
  head: "a".repeat(40),
  reason: "Its date test fails on the batch's version.",
  at: Date.parse("2026-12-28T09:00:00Z"),
  notRun: ["journeys"],
  change: "#102",
  link: "https://github.com/acme/meter/pull/102",
};
export const SENT_BACK_AGAIN: BatchSendBackFact = {
  head: "c".repeat(40),
  reason: "Its repair fails the leap-year test.",
  at: Date.parse("2026-12-28T10:00:00Z"),
  notRun: [],
  change: "#103",
  link: "https://github.com/acme/meter/pull/103",
};

const strip = () => inFrameTitled(`${TITLE} facts`, () => document.body.textContent ?? "");

/** The reasons drawn on screen, none while the section is closed: read inside the frame, so it closes over nothing. */
export const reasonsDrawn = () =>
  inFrameTitled(`${TITLE} facts`, () =>
    [...document.querySelectorAll<HTMLElement>('[data-history="batch"] li')]
      .filter((reason) => reason.checkVisibility())
      .map((reason) => reason.textContent ?? ""),
  );

export const SENT_BACK_ONCE = { title: TITLE, merge: "Merge", sentBack: [SENT_BACK] };

/**
 * The window on the merge card of `before`, its send-back reasons opened with
 * a press, once the app has put the card up again as `after` lists it.
 */
export async function refreshedWhileRead(before: object, after: object, arrived: string) {
  const home = await seededHome(before);
  const refreshed = await seededHome(after);
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  await openSize();
  await openWindow(bridge);
  await bodyDrawn(TITLE);
  await stageAtRest();

  await expect.poll(strip).toContain(SENT_BACK.reason);
  expect(await reasonsDrawn()).toEqual([]);
  await inFrameTitled(`${TITLE} facts`, () =>
    document.querySelector<HTMLElement>('[data-history="batch"] > summary')?.click(),
  );
  await expect.poll(reasonsDrawn).toEqual([expect.stringContaining(SENT_BACK.reason)]);

  bridge.push("miko:cards", refreshed["miko:cards:list"] as Card[]);
  await expect.poll(strip).toContain(arrived);
  expect([...new Set(bridge.unanswered)]).toEqual([]);
}
