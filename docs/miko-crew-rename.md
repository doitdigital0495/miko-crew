# The code names in three spellings

The app was Firstmate 3000, then Infinitary, and is now Miko Crew.
Its code names followed each rename, and the older ones stay readable for good, so a computer, a phone, a panel or a saved card from an older version keeps working.
This page says which names the app writes now, which older ones it still reads, and how every Firstmate 3000 name left in the tree is accounted for.
`docs/fork-brand.md` holds the rename from Infinitary itself: its script, its list of kept names and the check on built packages.

## What this build writes, and what it still reads

The code names follow one spelling, `OWN_SPELLING` in `src/shared/codeNames.ts`: `miko`, where Infinitary wrote `inf` and Firstmate 3000 `fm`.
The app's identity as a system knows it - its bundle id, data folders, background label and work folder - follows `OWN_IDENTITY`, which is still `inf`, with the bundle id `com.getinfinitary.infinitary` (`.dev` for development) and `Infinitary.app` (`APP_IDENTITIES`): an installed copy finds its saved work by these, so they change only together with a move of that work.

These names are Miko Crew's:

| Name | Written now | Still read |
| --- | --- | --- |
| A channel on the connection | `miko:` to a side that reads it | `inf:` and `fm:`, each also written to a side that reads no newer one (`docs/connection.md`, "Three spellings") |
| A card's hooks | `data-miko-*`, the `miko-*` classes, `miko.action`, `miko.stage`, `window.mikoAction` | `data-inf-*`, `inf-*`, `window.inf` and `window.infAction`, and `data-fm-*`, `fm-*`, `window.fm` and `window.fmAction` (`docs/ui-plugins.md`, the bridge's hooks) |
| A card's form fields | the names an older window sends, such as `inf-allow-…` | the same |
| The window's API | `window.mikocrew` | `window.infinitary` and `window.firstmate`, the same frozen API |
| A panel's modules | `@mikocrew/ui`, `@mikocrew/contracts` | `@infinitary/…` and `@firstmate/…` (`docs/personal-panels.md`) |
| The workspace's types | `miko-crew-env.d.ts` | `infinitary-env.d.ts` and `firstmate-env.d.ts` are removed at the next seed |
| The host global of panel modules | `__mikoCrewHost` | `__infinitaryHost`, `__firstmateHost` |
| The Claude seat's tools | `mcp__mikocrew__<name>` | `mcp__infinitary__<name>` and `mcp__firstmate__<name>` in a recorded or resumed conversation |
| A task's branch | `miko/<words>-<code>` | a branch keeps the name it was made with |
| The design skill | `.claude/skills/miko-crew-design/` | `infinitary-design` and `firstmate-3000-design`, which a personal workspace seed takes away |

These are still Infinitary's, since an installed copy, a system or saved data holds them (`until: "hidden-names"` in `scripts/name-rules.ts`):

| Name | Written now | Still read |
| --- | --- | --- |
| A setting | `INFINITARY_<NAME>` | `FM3000_<NAME>`; the newer name wins (`src/shared/envSettings.ts`) |
| The update and download orders | `fm:firstmate:update`, `fm:firstmate:update-download` and `fm:firstmate:update-progress` in every spelling (`FROZEN_CHANNELS`) | - |
| A task command | `infinitary-browser-axi` | `fm-browser-axi`, a link to the same launcher (`docs/axi-commands.md`) |
| Kept work, a seeded workspace, a source ref | `refs/infinitary/kept/`, `refs/infinitary/home-main`, `refs/infinitary/sources/` | `refs/fm3000/...`; a computer before protocol 8.4 is named the older ones (`docs/helper.md`) |
| A pairing link | `infinitary://join?`, which Devices shows | `firstmate3000://join?`, which a computer from before the rename built (`docs/devices.md`) |
| A downloaded artifact | `.infinitary-artifacts/` | a computer before protocol 8.4 writes `.firstmate-artifacts/` |
| A task's temporary folder marker | `.infinitary-temp` | `.fm3000-temp` (`docs/task-retention.md`) |
| A task export | `infinitary-tasks/1` | `fm3000-tasks/1` |
| The development package's stamp | `mikoCrewBuildFlavor` | `infinitaryBuildFlavor`, `fm3000BuildFlavor` |
| The vendored git's stamp | `.infinitary-source` | `.fm3000-source` |
| The app's SSH key comment | `infinitary` | `firstmate-3000` |
| The data folders | `infinitary`, `infinitary-dev` | `firstmate-3000`, `firstmate-3000-dev`, which the one-time move brings in once and keeps as the recovery copy (`docs/saved-data-compatibility.md`) |
| The background work's label | `com.getinfinitary.infinitary.work` (`.dev.work`) | `com.kunchenguid.firstmate3000.work`, which the move hands over (`docs/helper.md`) |
| The Linux package and command | `infinitary`, `/opt/infinitary/infinitary` | `firstmate-3000`, which the package replaces, conflicts with and provides, and its program paths, left as links (`docs/linux-packages.md`) |
| The development signer | `~/.infinitary/local-codesign`, "Infinitary Local Dev" | `~/.firstmate-3000/local-codesign`, left as it was for a rollback (`docs/local-code-signing.md`) |
| The release | the configured public destination (`packaging/release-source.json`), `v<version>` tags, universal ZIPs and disk images, and independent Stable/Alpha metadata | Both Homebrew taps, casks, app-prefixed tags and update files remain supported alongside direct installers; activated old-cask channels keep their usual upgrade path (`docs/alpha.md`, "The old-cask switch") |

Names nothing outside one run reads - scratch and socket folder prefixes and log prefixes - are renamed outright.
The app's git author is `Miko Crew <miko-crew@localhost>`, one constant in `src/core/workspace/git.ts` (`APP_GIT_NAME`, `APP_GIT_EMAIL`) for every commit the app makes for itself and for a batch's scratch commits; the address has no account behind it on any forge, so no one else's profile is linked to those commits.
A project's empty first commit is the one exception:
when the person's git signs commits and names them,
it is theirs and signed (`docs/fleet.md`,
"A new project's first commit");
a folder without git copied from another computer keeps its first commit under the app's name.
A repository the app made before keeps the author it was given.
Unless its connection has an explicit commit identity,
a crewmate's commits carry the name the computer's saved git settings give;
when they give none,
the signed-in GitHub,
GitHub Enterprise or GitLab account's private commit address,
and the same `Miko Crew <miko-crew@localhost>` only when there is none either (`docs/forge.md`,
"Commit identity on a connection"):
its session's shell carries that name in `GIT_AUTHOR_*` and `GIT_COMMITTER_*` (`src/core/workspace/commitName.ts`).

## The words

The app is Miko Crew, and the agent the person talks to is "your first mate", a common noun, never a name.
The design skill's `copy/Vocabulary.prompt.md` is the one home of that rule.
Code names built on `firstmate` - identifiers, files, stored values such as a card's author `firstmate` - stay; only how they are shown changed.

## Every old name, accounted for

`scripts/old-names.ts` is the ledger of Firstmate 3000's names: it finds every one in the files git sees, tracked or new - a name with 3000 in it, Firstmate 3000 spelled with a space, a hyphen or neither, and Firstmate 3000's code names above - and classifies each by rule as a reader, an identity, words or history.
`pnpm check` runs it, and it refuses an old name no rule classifies, so new code writes Miko Crew's names.
A **reader** is code that reads an old name, and the test that holds it.
An **identity** is a name a system outside the code holds: Firstmate 3000's bundle id, data folders, packages, casks, tags and development signer, which step 10 renamed and the move, the old-cask switch and the Linux packages still name; Firstmate 3000 itself, the app still installed on a computer, which the move, its hand-over and the old-cask switch take over from; Firstmate 3000's repository, which step 11 moved to the archive ("The repository" below); and names another program or a saved hash keeps, such as the Ollama alias, the placement salts and the Diagnostics series.
**Words** are the product's old name kept on purpose in prose: the vocabulary's never-say column; step 9 renamed the rest.
**History** is what was published or recorded: the changelog, release notes, contract revisions, recorded fixtures and cited design records.

`node scripts/old-names.ts --counts` counts them by family and class, and `--list` names each with its file and line.
A step that renames an identity or words removes its rules once nothing matches them; an old name kept on purpose gets a rule that says why.

## The repository

The code lives in the repository `packaging/brand.json` names, whose history holds Infinitary's, `infinitary-labs/infinitary-apps`, up to each sync (`docs/fork-brand.md`, "Merging what still has the old names").
That project's own history starts at one parentless commit of the tree its earlier project, `infinitary-labs/infinitary-archive`, held once every check had passed on it, and that one's at one parentless commit of the tree Firstmate 3000's main held.
Firstmate 3000's repository is `infinitary-labs/firstmate-3000-archive`: its commits, tags, releases and pull requests stay there, and GitHub forwards `kunchenguid/firstmate-3000` to it.
A pull request, issue or commit number from before step 11 of that first rename belongs to Firstmate 3000's archive, and one from before the move to `infinitary-labs/infinitary-apps` belongs to `infinitary-labs/infinitary-archive`.
The release records (`release-notes/archive.json`, `packaging/phone-release-archive.json`) name that history `infinitary-labs/infinitary`, the name it published its tags and phone builds under.

## A fresh history

Step 7 carries the release record across the new repository's one parentless commit: `release-notes/archive.json` (`docs/release-notes.md`, "A fresh history").

## Tests

`tests/old-names.test.ts` holds the ledger's refusal of a new old name; each reader's own test holds the name it reads, beside its new name.
