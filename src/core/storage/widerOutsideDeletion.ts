/**
 * The one switch for the places upstream deletes words from outside that Miko
 * Crew did not (docs/fork-brand.md). Off, deleting touches what it touched
 * before the merge: nothing set aside by a move or a join, no words or panel
 * drafts and kept files that were left alone, nothing in a copy a task left on
 * another computer beyond its due saved files. It is a constant on purpose:
 * no setting, button, environment value, saved record or message reaches it,
 * and only the captain's decision, as a code change, turns it on.
 */
export const WIDER_OUTSIDE_DELETION: boolean = false;
