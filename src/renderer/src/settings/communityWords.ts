import { agoShown } from "@shared/ago";
import { BRAND_DETACHED } from "@shared/brand";
import { COMMUNITY, communityHasAll } from "@shared/community";
import * as m from "@shared/i18n/messages.generated";
import type { MineItem, ShareAskKind, ShareStart } from "@shared/listingShare";
import {
  LISTED_EACH_ROWS,
  LISTED_ROWS,
  type ListedFound,
  type ListedOrder,
  type ListedRefusal,
  type ListedRow,
  type ListingsView,
} from "@shared/listings";
import { STAR_PAGE_URL } from "@shared/releaseTracking";
import type { LinkedItem } from "@shared/sharedCopies";

/**
 * What Settings' Community says and the order it says it in, for the window's
 * tabs (./CommunityTab.tsx) and the phone's page (./phonePages.ts) alike.
 */

export type SharedKind = ListedRow["kind"];

/** What Find is asked: the words typed, and one kind and an order when the person chose them. */
export type Question = {
  words: string;
  kind?: SharedKind;
  /** Absent, the newest first, or the best match while words are typed. */
  order?: Exclude<ListedOrder, "newest">;
};

/** The rows of both answers, in order; an item whose own place moved between the two is drawn once. */
export function joinedFound(before: ListedFound, { rows, ...rest }: ListedFound): ListedFound {
  const held = new Set(before.rows.map((one) => one.id));
  const { next: _next, ...said } = before;
  return { ...said, ...rest, rows: [...before.rows, ...rows.filter((one) => !held.has(one.id))] };
}

/** Whether Find offers one kind at a time: a kind has more than its first rows, or one is chosen. */
export function offersKinds(found: ListedFound | undefined, { kind }: Question): boolean {
  const most = found ? Math.max(found.shared.runbook, found.shared.panel) : 0;
  return most > LISTED_EACH_ROWS || kind !== undefined;
}

/** The orders Find offers: none for a list with nothing to put in order, nor from a home older than orders. */
export function offeredOrders(found: ListedFound | undefined): readonly ListedOrder[] {
  if (!found?.orders || Math.max(found.shared.runbook, found.shared.panel) < 2) return [];
  return found.orders;
}

/** The order the drawn rows are in; `best` is the best match for the words typed. */
type DrawnOrder = ListedOrder | "best";

const HEADINGS: Record<Exclude<DrawnOrder, "best">, Record<SharedKind, () => string>> = {
  newest: { runbook: m.communityNewestRunbooks, panel: m.communityNewestPanels },
  added: { runbook: m.communityMostAddedRunbooks, panel: m.communityMostAddedPanels },
  updated: { runbook: m.communityUpdatedRunbooks, panel: m.communityUpdatedPanels },
};

const COUNTED: Record<DrawnOrder, Record<SharedKind, (input: { count: number }) => string>> = {
  best: { runbook: m.communityRunbooksBest, panel: m.communityPanelsBest },
  newest: { runbook: m.communityRunbooksNewest, panel: m.communityPanelsNewest },
  added: { runbook: m.communityRunbooksAdded, panel: m.communityPanelsAdded },
  updated: { runbook: m.communityRunbooksUpdated, panel: m.communityPanelsUpdated },
};

/** What the rows under it are and in which order, or nothing when the kind's name alone says it. */
export function foundHeading(
  kind: SharedKind,
  total: number,
  {
    alone,
    searched,
    order: chosen,
  }: { alone: boolean; searched: boolean; order?: Question["order"] },
): string | undefined {
  if (total === 0) return undefined;
  const order = chosen ?? (searched ? "best" : "newest");
  if (alone) return COUNTED[order][kind]({ count: total });
  return order === "best" ? undefined : HEADINGS[order][kind]();
}

/** What a search that found nothing says. */
export function nothingFound({ words, kind }: Question): string {
  if (kind === undefined) return m.communityNoMatch({ words });
  return kind === "runbook"
    ? m.communityNoMatchRunbooks({ words })
    : m.communityNoMatchPanels({ words });
}

/** The way to the rows left out: the next ones of the kind shown alone, or that kind alone. */
export function moreWords(kind: SharedKind, total: number, shown: number, alone: boolean): string {
  if (alone) return m.communityShowMoreCount({ count: Math.min(total - shown, LISTED_ROWS) });
  return kind === "runbook"
    ? m.communityShowAllRunbooks({ count: total })
    : m.communityShowAllPanels({ count: total });
}

export function sharedKindName(kind: SharedKind): string {
  return kind === "runbook" ? m.communityRunbooks() : m.communityPanels();
}

/** What stands in for a kind's rows when it has none. `never` is a list no answer ever filled. */
export function noSharedItems(kind: SharedKind, never: boolean, asking: boolean): string {
  if (never) return asking ? m.communityReading() : m.communityNotRead();
  return kind === "runbook" ? m.communityNoRunbooks() : m.communityNoPanels();
}

/** Why the list may not be the newest, or null while it is. */
export function staleListWords(
  state: ListingsView["state"] | undefined,
  readAt: number | null,
  now: number,
): string | null {
  if (state === "unreadable") return m.communityUnreadable();
  if (state !== "out-of-reach") return null;
  return readAt === null
    ? m.communityOutOfReachNever()
    : m.communityOutOfReach({ ago: agoShown(readAt, now) });
}

/** Why an item is not shown or added. */
export function refusalWords(why: ListedRefusal): string {
  switch (why) {
    case "out-of-reach":
      return m.communityOutOfReachNever();
    case "unreadable":
      return m.communityUnreadable();
    case "unlisted":
    case "withdrawn":
      return m.communityWhyGone();
    case "moved":
      return m.communityWhyMoved();
    case "blocked":
      return m.settingsPolicyBlocked();
    case "unfetched":
      return m.communityWhyUnfetched();
    case "taken":
      return m.communityWhyTaken();
    case "unusable":
      return m.communityWhyUnusable();
  }
}

export type CommunityLink = {
  id: "github" | "discord" | "x";
  title: string;
  /** Empty where the row says no more than its title. */
  line: string;
  url: string;
  /** What a screen reader hears for a button that reads only Open. */
  name: string;
};

/** Heads the links on the computer and the phone: its words name all three places, so they stand only where all three do. */
export function communityGroup(): string {
  return communityHasAll() ? m.settingsCommunityGroup() : m.settingsCommunityGitHub();
}

/**
 * The project on GitHub, and its Discord and account on X where it has them
 * (`COMMUNITY`). A detached build (`BRAND_DETACHED`) never reads whether the
 * person starred the project, so it asks for no star.
 */
export function communityLinks(starred: boolean): CommunityLink[] {
  const github: CommunityLink = {
    id: "github",
    title: m.settingsCommunityGitHub(),
    line: BRAND_DETACHED
      ? ""
      : starred
        ? m.settingsCommunityGitHubStarred()
        : m.settingsCommunityGitHubAsk(),
    url: STAR_PAGE_URL,
    name: m.settingsCommunityGitHubOpen(),
  };
  const rows = [github];
  if (COMMUNITY.discord)
    rows.push({
      id: "discord",
      title: m.settingsCommunityDiscord(),
      line: m.settingsCommunityDiscordLine(),
      url: COMMUNITY.discord,
      name: m.settingsCommunityDiscordOpen(),
    });
  if (COMMUNITY.x)
    rows.push({
      id: "x",
      title: m.settingsCommunityX(),
      line: m.settingsCommunityXLine(),
      url: COMMUNITY.x,
      name: m.settingsCommunityXOpen(),
    });
  return rows;
}

/** What the list still holds of an item the person made, taken back or not. */
const LISTED: ReadonlySet<MineItem["stands"]> = new Set([
  "shared",
  "taken-back",
  "harmful",
  "gone",
]);

/** The page an item the person made opens, under the name the list holds it by. */
export const minePage = ({ id, kind, name, listing, stands }: MineItem) =>
  LISTED.has(stands) ? { id: listing ?? id, kind, name } : undefined;

/**
 * How an item the person made stands in the public list, and once it is shared
 * how many times it was added, or what its open share task does.
 */
export function mineStandsLine({ open, bringing, stands, version = "", adds }: MineItem): string {
  if (bringing) return m.communityMineBringing();
  if (open === "share") return m.communityMineSharing();
  if (open === "take-back") return m.communityMineTakingBack();
  switch (stands) {
    case "unshared":
      return m.communityMineNotShared();
    case "shared":
      if (!adds) return m.communityMineShared({ version });
      return adds.total === 0
        ? m.communityMineSharedFew({ version })
        : m.communityMineSharedAdds({ version, count: adds.total });
    case "taken-back":
      return m.communityMineTakenBack();
    case "harmful":
      return m.communityMineHarmful();
    case "gone":
      return m.communityMineGone();
    case "signed-out":
      return m.communityMineSignedOut();
    case "unread":
      return m.communityNotRead();
  }
}

export type MinePress<Ask extends ShareAskKind = ShareAskKind> = {
  ask: Ask;
  label: string;
  name: string;
};
type OwnPress = MinePress<Exclude<ShareAskKind, "bring">>;

/** The presses an item the person made has, each with its button's word and the name a screen reader hears. */
export function minePresses({ name, open, stands, version }: MineItem): OwnPress[] {
  // The registry lists nothing again that was withdrawn as harmful.
  if (open !== undefined || stands === "harmful") return [];
  const share: OwnPress =
    version === undefined
      ? { ask: "share", label: m.listingShareButton(), name: m.listingShareNamed({ name }) }
      : {
          ask: "share",
          label: m.communityShareNewVersion(),
          name: m.communityShareNewVersionNamed({ name }),
        };
  if (stands !== "shared") return [share];
  return [
    share,
    {
      ask: "take-back",
      label: m.communityTakeBack(),
      name: m.communityTakeBackNamed({ name }),
    },
  ];
}

/**
 * The press that brings what changed on GitHub into the person's own, while
 * the shared copy holds something theirs does not; it takes Share new
 * version's place, since its card offers that too.
 */
export function bringPress({ name, open, stands, copy }: LinkedItem): MinePress | undefined {
  if (open !== undefined || stands !== "shared") return undefined;
  // With their own copy unread there is nothing safe to add the change to.
  if (copy?.stands !== "theirs" && copy?.stands !== "both") return undefined;
  return copy.stands === "both"
    ? { ask: "bring", label: m.communityBringBoth(), name: m.communityBringBothNamed({ name }) }
    : { ask: "bring", label: m.communityBringIn(), name: m.communityBringInNamed({ name }) };
}

/** Why a press on an item the person made started nothing; null is a request that came to nothing. */
export function shareRefusal(
  answer: Extract<ShareStart, { started: false }> | null,
  ask: ShareAskKind,
): string {
  if (answer?.why === "runbook-off")
    return m.listingShareRunbookOff({ runbook: m.settingsRunbookShareName() });
  if (answer?.why === "not-yours") return m.listingShareNotYours();
  if (ask === "bring") return m.communityBringFailed();
  return ask === "take-back" ? m.communityTakeBackFailed() : m.listingShareFailed();
}
