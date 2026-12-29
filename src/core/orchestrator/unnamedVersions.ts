/**
 * Upstream also carries a merge click onto a version of a task this change's
 * record names nowhere, when that task's own approval covers it. Miko Crew did
 * not (docs/fork-brand.md): beside the branch itself and a batch version, only
 * the bases the record names keep it (`approvedBaseCandidates`). A constant on
 * purpose: only the captain's decision, as a code change, turns this on.
 */
export const APPROVALS_CARRY_ONTO_UNNAMED_VERSIONS: boolean = false;
