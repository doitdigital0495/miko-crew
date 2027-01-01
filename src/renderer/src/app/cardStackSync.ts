import { cardStackVersion } from "@shared/cardStackVersion";
import { homeCardsOf } from "./predictedCards";
import type { ShellGet } from "./store";

const CARD_SYNC_MS = 10_000;
const matched = new WeakMap<
  ShellGet,
  { snapshot: ReturnType<typeof homeCardsOf>; version: string }
>();

/** A delayed reply cannot replace a newer snapshot already drawn in this window. */
export async function syncCardStack(get: ShellGet): Promise<void> {
  const sync = window.mikocrew.cards.sync;
  if (!sync || !get().cardsSnapshotLoaded) return;
  const home = await window.mikocrew.app.healthcheck();
  if (!home.changes?.includes("card-stack-sync")) return;
  const snapshot = homeCardsOf(get());
  const last = matched.get(get);
  const version = last?.snapshot === snapshot ? last.version : await cardStackVersion(snapshot);
  if (homeCardsOf(get()) !== snapshot) return;
  const answer = await sync(version);
  if (homeCardsOf(get()) !== snapshot) return;
  if (!answer.stale) {
    matched.set(get, { snapshot, version: answer.version });
    return;
  }
  const cards = await window.mikocrew.cards.list();
  if (homeCardsOf(get()) === snapshot) {
    get().applyCards(cards);
    matched.set(get, { snapshot: homeCardsOf(get()), version: answer.version });
  }
}

export function startCardStackSync(get: ShellGet): void {
  let checking = false;
  const timer = window.setInterval(() => {
    if (checking) return;
    checking = true;
    void syncCardStack(get)
      .catch((error: unknown) => console.warn("Card stack sync failed", error))
      .finally(() => {
        checking = false;
      });
  }, CARD_SYNC_MS);
  window.addEventListener("pagehide", () => window.clearInterval(timer), { once: true });
}
