# The name Miko Crew

The app is Miko Crew in its source, its words and its packages.
It is based on Infinitary, whose name stays only where a rule in `scripts/name-rules.ts` says why and until when.
`packaging/brand.json` holds the shown name and the repository, which `src/shared/brand.ts` gives the app's own code and the release scripts.

## The rename script

`node scripts/rename-source.ts` renames every tracked file: its words, its code names and its file name.
Running it again changes nothing.
`node scripts/rename-source.ts --check` names each file that no longer follows it, and `pnpm check` runs that, so new code writes Miko Crew's names.

- **A shown name** becomes `Miko Crew`, with the words around it: "a" for "an" (never in a German file, where "an" means "to"), French without the elision the name does not take (`d’Infinitary` is `de Miko Crew`, `l’Infinitary` is `le Miko Crew`), a German compound with its hyphens (`Miko-Crew-Version`) and the plural `Miko Crews`.
  "Infinitary's maker" in English words is "the Miko Crew project".
- **A code name** takes the joined form its place needs: `MikoCrew`, `mikoCrew`, `miko-crew` or `mikocrew`.
- **A short code name**, `inf`, becomes `miko` in a channel, a card hook, a class, a bridge call or a branch name ("Code names" below).
  A task or issue key such as `INF-1234` is a record's own and stays.
- **In an address** the name's space is written `%20`, and where a space cannot stand - a Swift module, a phone's process in its log, a path, a user agent, an object's key - the name takes the joined form; `--check` refuses `Miko Crew` there.
- **A dependency patch** it rewords gets its new hash in `pnpm-lock.yaml`, which an install checks.
- **A lowercase name no rule knows** is left as it is and reported, never renamed: it may be a label another program holds or a constant a key was made from.

Generated files follow their own scripts, so run the generators after it.

## What keeps the old name

`KEPT` in `scripts/name-rules.ts` is the one list, each rule with its reason and `until`, when it goes:

- `never`: the license, its copyright line and its notice, Infinitary Labs, the address of the project this one is based on, and what is written in commits already made.
- `hidden-names`: the app id, the data folders, the Linux package, the program's file name, the `infinitary-*` commands, the settings in the environment, the secrets labels, the git refs and the markers an installed copy, a system or saved data holds.
  One change renames them together with the move of what an installed copy already has.
- `own-services`: addresses, registrations and accounts of Infinitary's that a service of this project's own replaces.
- `old-versions-gone`: what a copy from before the rename still writes or asks for.

`node scripts/rename-source.ts --counts` counts the names each rule keeps.
`HAND_WRITTEN` lists the files whose names the script leaves alone, such as this page and `NOTICE`, which name Infinitary on purpose; there it writes anew only a path to a file or folder the rename moved.
It also lists the records that a changed letter would break: the manifests of published releases, which are pinned by their hash, and the recorded sessions of the replay check, whose labels name a card by a hash of its words.
A release note's words are renamed, but its id and its file keep their name, since published manifests list notes by id.

## Code names

`src/shared/codeNames.ts` holds the three spellings the code names have had: `fm`, `inf` and `miko`, spelled out `firstmate`, `infinitary` and `mikocrew`.
This build writes `miko` and reads all three, so a computer or a phone on an older version still connects, a card or a panel it saved still works, and a conversation it started still resumes.
`docs/miko-crew-rename.md` lists each name with what is written and what is read, and `docs/connection.md`, "Three spellings", says how two sides agree on one.

## The packed check

`node scripts/packed-names.ts <package or folder>...` opens what a build made and exits 1 naming each old name no rule allows.
It reads the package, not the source, so it finds a name that a build step, a tool or a template put in.

- A folder is an unpacked app, its `app.asar` and the source it carries for its first mate included.
- A `.deb` is read with its control data and install scripts, and an `.apk` with its compiled words; reading them takes `dpkg-deb` and `unzip`.
- A Windows `.exe` is read for its version details and its other readable text; an installer keeps the app itself compressed, so the unpacked app is named beside it.
  Its internal name is its own file name, which the build copies there, so that one detail keeps `Infinitary` as long as the file does.

It follows the same `KEPT` list, and `PACKED` adds what only a package holds.
`linux-packages.yml` and `windows.yml` run it on every build of the packages, and `fork-release.yml` on the Android release app, so a build that leaves a name fails there.
`--counts` counts what each rule allowed.

## Merging what still has the old names

Upstream's changes arrive in upstream's names each week, and a branch started before the rename holds them too.
`node scripts/merge-renamed.ts <commit>` merges either way: an upstream commit into this project, or the renamed main into an older branch.
It renames the commit both sides grew from, this branch and the other by the script here, and merges those, so a name is never a conflict and what conflicts is a real difference.
A plain `git merge` conflicts wherever this project changed a line the rename touched, since the common commit still has the old names.

The merge is left uncommitted with the other commit itself as its second parent, so the history keeps upstream's commits and tags.
A generated file both sides changed keeps this side's copy, since a generator writes it whole.
Resolve what conflicts, run the generators, and commit.
After taking in an upstream commit, run `node scripts/upstream-long-files.ts <commit>` and commit the list it writes (`docs/testing/files-long-upstream.md`).
A lowercase name no rule knows is named, and gets a rule or a rename in the same change.

## Downloads

A release names its downloads from `src/shared/brand.ts`: `Miko-Crew-<v>-windows-x64-setup.exe` and `Miko-Crew-<v>-windows-x64.zip`.
The Linux download keeps `infinitary-<v>-linux-amd64.deb`: the password-free updater every installed copy carries builds that name itself, so a renamed package would stop Linux updates.
The AppImage keeps `infinitary-<v>-linux-x86_64.AppImage` for the same reason: an installed home asks for that name to update a paired computer (`src/core/devices/publishedBuilds.ts`).
The build jobs still produce the files under their electron-builder names, and `scripts/fork-release.ts assemble` renames them when it assembles the bundle.
A release made before the rename carries the old names.
`scripts/fork-release.ts` verifies and `infra/home-feed/sync.sh` mirrors either set, never a mix.

## The logo

The app's icon is Miko Crew's own, a command prompt in Miko's speech bubble, drawn once in the design skill's `assets/app-icon.svg` ("Iconography" in its `readme.md`).
An upstream change to the icon arrives as a conflict that keeps this one.

- **Follows it:** the Windows, Linux and Mac icons and the Linux top bar mark (`docs/architecture.md`, "App icon"), the Android launcher and alert icons (`docs/android.md`, "The app icon"), the docs site's tab icon, and the top of `README.md`, which shows the skill's `miko-crew-lockup-light.svg` and `-dark.svg`.
- **Keeps Infinitary's hexagons:** the iPhone app's icon, the store listings, the Mac installer's background, and the docs site's header and share pictures, none of which this repository publishes.
- **Never takes the logo:** the first mate and crew, the marks and colors inside the window, and every app id.

## Service addresses and rollbacks

`packaging/release-source.json` selects the home update feed and this repository's release page.
The app accepts the former fork page when reading a previously published feed, but new releases name the current repository.
The home also publishes the starter model file maintained by `.infinitary/rules/starter-models.md`.
The updater does not consult the historical Homebrew taps.
Diagnostics has no fallback host, and a Careful pull request records its proof without a third-party link.

Fork release numbering continues from the fork's own releases and reserved numbers.
The resolver requires the previous published fork release in the new build's history and refuses rollback if saved-data schema or format files differ.
Before publication, validate the downgrade on a disposable copy of the data as described in `docs/alpha.md`.
The weekly full sync renames upstream source on the merge branch; it is not a runtime or release dependency.

`node scripts/own-addresses.ts` checks source, packaging and workflow files for upstream addresses.
Exceptions are individual address and file pairs with a reason; the phone exceptions stay only until the relay and iPhone cutover lands.

## What Miko Crew holds back

Some upstream behavior stays in the source behind a constant, off, so that a merge adds nothing the person did not choose.
Only the captain's decision, as a code change, turns one on.
The pages that describe such behavior carry a "Held in Miko Crew" note.
After a merge, check that each is still off and still read where its behavior starts.

- `DIRECTIONS_DECIDE_MERGES` (`src/shared/directionsDecideMerges.ts`): no saved direction decides a merge, and the wake for a held batch names none of the inputs that would.
- `HELD_CONTRACT_CHANGES` (`src/core/connection/contractChanges.ts`) and the matching channels' reach:
  a window that controls the first mate does not move it,
  change its computer's startup,
  panel recovery or update channel,
  check it for updates,
  run its administrator steps or install a client there.
- `SPOKEN_YES_APPROVES` (`src/core/orchestrator/spokenYes.ts`): a spoken yes approves nothing that takes a click, discards no work and marks no draft ready for review.
- `APPROVALS_CARRY_ONTO_UNNAMED_VERSIONS` (`src/core/orchestrator/unnamedVersions.ts`): an approval moves onto another task's version only when the change's own record names it.
- `APP_MERGES_COUNT` (`src/core/projectFiles/appMergesCount.ts`): a merge the app made itself applies no changed project file.
- `VALIDATION_WRITES_CARRY` (`src/shared/liveValidation.ts`): an approved validation write holds for one version.
- `ACTION_APPROVAL_COVERS_CHECK_RUN` (`src/core/tasks/liveValidation.ts`): an approved action does not approve the check run it started.
- `ALLOWANCES_FOLLOW_WORK` and `PLAN_YESES_SERVE_PARTS` (`src/core/tasks/alreadyAllowed.ts`): an allowance ends with its task, and a yes on a plan serves no task the plan filed.
- `KEPT_WRITES_USE_CONNECTION` (`src/core/integrations/keptWriteHand.ts`): a kept write goes on its own yes, never on a connection's.
- `INTEGRATIONS_COMMAND_PASSES_GATE` (`src/core/policy/actionKinds.ts`): an integrations command takes the action gate like any other.
- `LATER_PERSONAL_RULES_TURN_ON` (`src/core/orchestrator/runbookRuleKeeper.ts`): a personal rule added or changed after its runbook was turned on arrives paused.
- `ALLOWANCE_PASSES_STARTED_WORK` (`src/core/tasks/taskHolds.ts`): an allowance wait still stops a merge or close without a click.
- `STALL_DIRECTION_STARTS` (`src/core/orchestrator/noticeWakes.ts`): a stall fix starts from a card, never from a direction.
- `CREW_READS_CONVERSATION` (`src/shared/crewReads.ts`):
  a crewmate reads neither the person's conversation nor their presses and replies across tasks,
  and its word search of earlier tasks reads titles,
  goals and reports alone.
- `REMOTE_SIGNS_GIVES` (`src/core/secrets/remoteDecisions.ts`), with `signsGives` in both phone kits: a secret is given to a connection only by a press on the first mate's computer.
- `widerApprovals` (`src/core/secrets/protected.ts`): a secret's allowance covers what its card names, on this home, and lasts no longer; no yes covers a whole project, and the settings' words say so.
- `reuseKeptApps` and `splitTokenHosts` (`mcpIntegrationOptions.ts`) and `X_OFFERED` (`src/shared/x.ts`):
  a kept app is not reused,
  and a sign-in split over two hosts,
  X's included,
  is refused,
  by the form and by a card that gives a kept secret.
- `WIDER_OUTSIDE_DELETION` (`src/core/storage/widerOutsideDeletion.ts`):
  deleting words from outside touches the saved conversations,
  due saved files,
  waiting messages,
  rule runs and panel entries it touched before 0.8.25.
  It leaves set-aside folders,
  copies left after a move,
  outputs saved beside a conversation,
  an open task's Antigravity conversation,
  overflow texts,
  timeline lines and kept questions (`docs/task-retention.md`,
  "The one list of live places"),
  and the one-time step over earlier cards changes nothing.
  A conversation over 2 GiB is inside it, on the captain's decision; another text file that large is not.
- `RESTING_PASS_HELD`,
  `WAIT_MOVES_HELD`,
  `LEFTOVER_REMOVAL_HELD`,
  `DISCONNECT_MOVES_HELD` and `DAILY_LISTING_READ_HELD`:
  the app clears no resting task's caches,
  moves no waiting work,
  deletes no batch branch but its own,
  moves no task when an account is disconnected and reads the shared list only when a person opens it or adds from it, never after a share ended.
- `SHARED_LIST_OFFERED` (`src/shared/sharedList.ts`):
  the project has no public list of shared panels and runbooks,
  so Find, Mine and Share stay away on the computer and both phones,
  no agent is told of a list and none is read.
  Create the `registry` branch before turning it on.
  A welcome says whether its home has one (`shared-list`), which is why the name is among the held changes.

## What arrives as upstream made it

These came with Infinitary 0.8.25 and have no hold here, so a person meets each of them as upstream wrote it:

- **Cloud sandboxes.**
  A task can run in a rented cloud machine.
  Nothing leaves before the person connects an account and presses Allow (`docs/helper/runs-on-a-cloud-sandbox.md`).
- **The app's web address opened to any device.**
  Off until the person turns it on (`docs/devices.md`).
- **Allow for this task.**
  It is the first button of an approval card.
- **A local merge closes the task's earlier pull request** when that one is still open.
- **Videos.**
  A crewmate can make a clip on the person's Grok allowance.
  With Videos turned off for Grok, `videoRefusal` refuses every request (`docs/video-generation.md`).

## Installing over an older copy

The installer keeps the app id, the data folders and the `Infinitary.exe` name, so a build with the new name installs over one with the old name and keeps tasks, sign-ins and pairing.

## After a merge that changes the names

The home computer runs an installed copy of `infra/home-feed/sync.sh`, which `install.sh` copies; run `infra/home-feed/install.sh` there before the first release under new names, or it refuses every such release.

## Links

Miko Crew sends feedback, help and project links to its own repository, never to the project it was made from.
`BRAND_REPOSITORY` in `src/shared/brand.ts` (read from `packaging/brand.json`) is the one address they come from.

- `/feedback` addresses `BRAND_REPOSITORY`'s issues (`src/core/feedback/feedbackHost.ts`).
- `src/shared/sitePages.ts` points the privacy page at `PRIVACY.md` in the repository, the downloads page at its releases, and the allowance reader's help at the repository's `docs/quota.md` (`repositoryDocsPage`).
  The phone's generated contract carries the same two addresses.
- `BRAND_DETACHED` switches off the release note's star ask and its closing link to the project's X account, and has Settings, General, Sharing say which copies read the home's own feed and send the update check's mark, and which send none (`settingsSharingUpdateCheckOwnFeed`).
- The first mate's prompt names `BRAND_REPOSITORY_PAGE` as where its source is public.
- The install notice (`packaging/alpha-notice.txt`) names the repository and its `PRIVACY.md`,
  and says the update check's mark goes to the server the copy reads and that diagnostics are sent only when the running app has a destination,
  built in or set in its environment at launch.
  A site ID without a host sends nothing (`resolveTelemetryConfig`).
  The mark leaves only from an installed Mac or Linux copy; a Windows copy reads the feed without it, and a source or Homebrew copy sends none (`docs/sharing.md`, "The update check's active mark"), so the Settings line and `PRIVACY.md` say that and promise no more.
- The repository's own pages (`README.md`, `NOTICE`, `CONTRIBUTING.md`, `PRIVACY.md`, `.github/ISSUE_TEMPLATE`) say the project is based on Infinitary, is MIT-licensed and is not made by Infinitary Labs; a security report goes to GitHub's private vulnerability reporting, and there is no contributor license agreement: `contributor-agreement.yml` runs only in the project it belongs to, and the fork's branch rule requires no such status; the intake scripts ask for the status only in `AGREEMENT_PROJECT` (`docs/public-ci.md`, "The contributor agreement check").

Two services stay with Infinitary for now: the phone alert relay (`PHONE_PUSH_RELAY`) and the GitHub sign-in app (`src/core/forge/providers/github/oauth.ts`).
The App Store link stays.
