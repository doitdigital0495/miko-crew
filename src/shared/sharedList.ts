import type { ThisMac } from "./devices";

/**
 * Whether Miko Crew has a public list of shared panels and runbooks
 * (docs/fork-brand.md, "What Miko Crew holds back"). The list is a branch of
 * the project's own repository, and there is none, so every way into Find and
 * Share stays away. Only the captain's decision, as a code change made once
 * that branch exists, turns it on.
 */
export const SHARED_LIST_OFFERED: boolean = false;

let offered = SHARED_LIST_OFFERED;

/** An unpackaged run that names a stand-in list (`StandIns.listingsUrl`) has one. */
export function offerSharedList(on: boolean): void {
  offered = on;
}

/** Whether this computer's own first mate has the list. */
export const sharedListOffered = (): boolean => offered;

/** Whether the first mate a window works with has the list: it says so, and one that says nothing has none. */
export const sharedListShown = (thisMac: ThisMac | null): boolean => thisMac?.sharedList === true;
