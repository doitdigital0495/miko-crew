/**
 * Upstream lets a call's spoken yes, after a read-back, press Merge, send a
 * kept write or give an approval. Miko Crew had no such way (docs/fork-brand.md):
 * those stay clicks. A constant on purpose: only the captain's decision, as a
 * code change, turns this on.
 */
export const SPOKEN_YES_APPROVES: boolean = false;
