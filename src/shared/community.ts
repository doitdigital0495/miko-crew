/**
 * Where Miko Crew's own community lives outside its GitHub repository
 * (docs/release-notes.md "The star ask"). Null where it has no such place:
 * Settings -> Community and its settings search then name none. Filling one
 * in brings its row back; the tab's group heading and search words name
 * GitHub, Discord and X together, so both are read as "has one" only when
 * both are filled in.
 */
export const COMMUNITY: { discord: string | null; x: string | null } = {
  discord: null,
  x: null,
};

/** Whether the heading and search words that name GitHub, Discord and X are true. */
export function communityHasAll(): boolean {
  return COMMUNITY.discord !== null && COMMUNITY.x !== null;
}
