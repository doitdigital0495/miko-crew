# Files already long upstream

The size check's warning line passes over the files `scripts/upstream-long-files.json` names (`docs/testing.md`, "The size check's warning line").
They are the code files that already had 1,775 lines or more in the upstream commit this project last took in, under this project's names.
Splitting one of them here would leave each later upstream change to it to be merged by hand,
so a red `size-warning` run means a file this project made long.

Each sync rewrites the list with `node scripts/upstream-long-files.ts <upstream commit>` after its merge and commits it (`docs/fork-brand.md`, "Merging what still has the old names").
A file upstream has split leaves the list, and the warning reads it again.

Only the warning and its split tasks read the list.
The ceiling and the headroom hold a listed file like any other: no change grows it past 1,800 lines, and none passes 2,000.
