/**
 * Upstream lets a call's spoken yes, after a read-back, press Merge, send a
 * kept write, give an approval, discard work or mark a draft ready for review.
 * Miko Crew had no such way (docs/fork-brand.md): those stay clicks. A constant on purpose: only the captain's decision, as a
 * code change, turns this on.
 */
export const SPOKEN_YES_APPROVES: boolean = false;
