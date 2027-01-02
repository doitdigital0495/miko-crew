/**
 * The one list of names for the rename from Infinitary to Miko Crew
 * (docs/fork-brand.md). `scripts/rename-source.ts` renames the source by it,
 * `pnpm check` refuses a source file that no longer follows it, and
 * `scripts/packed-names.ts` reads built packages by it.
 *
 * Every old name is one of three things: kept by a rule in `KEPT` that says
 * why and until when; renamed; or, for a lowercase name no rule knows,
 * unclassified, which is left as it is and reported. A lowercase name may be
 * a key-derivation constant or a label another program holds, so none is
 * ever renamed by default.
 */

/** When a kept name goes. `never` is the license, history and names other systems own. */
export type Until = "never" | "hidden-names" | "own-services" | "old-versions-gone";

export type KeptName = {
  /** What the rule covers: each match keeps every old name inside it. */
  readonly match: RegExp;
  readonly why: string;
  readonly until: Until;
  /** Only in files whose path from the repository root matches. */
  readonly path?: RegExp;
  /** A catch-all for what is left, which a rename family wins over. */
  readonly broad?: true;
  /** Never in a package: names of tests or records, which no build carries. */
  readonly sourceOnly?: true;
};

/** A file a build made, by its path in the package, where a rule's source path says nothing. */
export type PackedFile = { readonly path: string };

/** Files the script never edits: they name the project this one is based on, or old names on purpose. */
export const HAND_WRITTEN: readonly {
  path: RegExp;
  why: string;
  /** Pinned by a hash or a label, so not even a moved file's path is written anew in it. */
  sealed?: true;
}[] = [
  { path: /^(LICENSE|NOTICE|CLA\.md)$/, why: "the license, its copyright line and its notice" },
  {
    path: /^(README\.md|CONTRIBUTING\.md|PRIVACY\.md|docs\/fork-brand\.md|docs\/(miko-crew|infinitary)-rename\.md)$|^\.github\/ISSUE_TEMPLATE\//,
    why: "already written in Miko Crew's name, saying what it is based on",
  },
  {
    path: /^(scripts\/(name-rules|rename-source|merge-renamed|packed-names|old-names)\.ts|tests\/(rename-source|merge-renamed|packed-names|old-names|upstream-long-files)\.test\.ts)$/,
    why: "the rename itself, which names the old names to find them",
  },
  {
    path: /^scripts\/own-addresses\.ts$/,
    why: "the build guard matches former addresses verbatim so it can reject their use",
  },
  {
    path: /^src\/shared\/codeNames(\.test)?\.ts$|\/PhoneChannelTests?\.(kt|swift)$/,
    why: "every spelling of the code names, the older ones read for good",
  },
  {
    path: /^release-notes\/(releases\/|archive\.json$)/,
    why: "the manifests of releases already published, which are pinned by their hash",
    sealed: true,
  },
  {
    path: /^tests\/fixtures\/replay\//,
    why: "recorded sessions, whose cards the hand-made labels name by a hash of their words",
    sealed: true,
  },
  {
    path: /^tests\/fixtures\/merge\//,
    why: "recorded merge cases, frozen in a manifest by a hash of their words",
    sealed: true,
  },
];

export const KEPT: readonly KeptName[] = [
  // --- never: the license's owner, addresses and records other systems hold ---
  {
    match: /Infinitary (Standby Secrets|Secret Approvals|Secrets)(?![A-Za-z])/g,
    why: "password store names that keys kept up to 0.8.19-alpha.9006 are under, still read",
    until: "old-versions-gone",
  },
  { match: /Infinitary Labs/g, why: "the copyright holder's name", until: "never" },
  {
    match: /infinitary-labs(\/[A-Za-z0-9_.-]+)?|infinitary-archive/gi,
    why: "the project this one is based on, by its address",
    until: "never",
  },
  {
    match: /doitdigital0495\/infinitary-apps/g,
    why: "this repository's address before its move, which older feeds and records name",
    until: "old-versions-gone",
  },
  { match: /Infinitary-(LICENSE|NOTICE)\.txt/g, why: "the license files of the project this one is based on", until: "never" },
  {
    match: /"(id|dark|light)": "[a-z0-9.-]+"|\bthe now-infinitary note\b/g,
    why: "a release note's id, which the published manifests list it by",
    until: "never",
    path: /^release-notes\/changes\//,
    sourceOnly: true,
  },
  {
    match: /\brelease-notes\/(changes|pictures)\/[a-z0-9-]*infinitary[a-z0-9.-]*/g,
    why: "a release note's file, which is named by its id",
    until: "never",
  },
  {
    match: /(?<=["'`])(now-infinitary|app-menu-names-infinitary|infinitary-(link|run|status|command(-acts|-never-crew|-old-name(-warning)?)?))(?=["'`])/g,
    why: "a release note's id, which the published manifests list it by",
    until: "never",
    path: /^release-notes\//,
  },
  {
    match: /(?<=replaceAll\(")Infinitary(?=", "MikoCrew"\))/g,
    why: "the iPhone project's folders as a fixture of real past changes names them",
    until: "never",
    path: /^tests\/phone-worked-out\.test\.ts$/,
  },
  { match: /Infinitary-Outside-Pull-Request/g, why: "a trailer in commits already made, which the release notes read", until: "never" },

  {
    match: /Infinitary's `inf:cards`|to a computer on Infinitary\b/g,
    why: "a sentence of the docs that says which older names are read",
    until: "never",
    path: /^docs\//,
  },

  // Two lines of saved-data files, matched by their own words so that a built
  // package is read by the same rules. `scripts/fork-release.ts resolve` refuses
  // a release when either file differs from the upstream release it rolls back to.
  {
    match: /(?<=docs\/axi-commands\.md, ")Infinitary(?= from your terminal")/g,
    why: "a comment in the saved-data migrations, a file the fork release compares with upstream's",
    until: "hidden-names",
  },
  {
    match: /(?<=Your saved work was opened by a newer version of )Infinitary(?=\. Keep or reinstall)/g,
    why: "the saved-data refusal message, in a file the fork release compares with upstream's",
    until: "hidden-names",
  },

  // --- own-services: addresses and registrations other parts replace ---------
  {
    match: /[A-Za-z0-9.@-]*getinfinitary\\?\.com|(?<=["'`])getinfinitary\b|infinitary-9707c[A-Za-z0-9.-]*|infinitary-docs\b|apps\.apple\.com\/[A-Za-z0-9/._-]*infinitary[A-Za-z0-9/._-]*/g,
    why: "an address or registration that is not this project's yet",
    until: "own-services",
  },
  {
    match: /(com|app)(\\.|[./])getinfinitary([./](app|infinitary|installation|debug)\b)?|Lcom\/getinfinitary\/app/g,
    why: "the app ids, and the Android package named after its id",
    until: "hidden-names",
  },

  // --- hidden-names: what an installed copy, a system or saved data holds -----
  { match: /INFINITARY(_[A-Z0-9_]*|\b)/g, why: "settings in the environment, and the constants named after them", until: "hidden-names" },
  {
    match: /\binfinitary(-(<tool>|<name>|[a-z]+|\*|\$\{[^}]*\}))?-axi\b(\.cmd)?|\binfinitary-(load-run|win-launch|crew-shell|update|allow-updates|load-supervisor|graphics-use|keeper|git-gate|folder-watch|fseventsd-restart|tailscale)\b(\.exe)?|git-credential-infinitary\b/g,
    why: "a command or a helper program's file name",
    until: "hidden-names",
  },
  {
    match: /60-infinitary-inotify\.conf/g,
    why: "a system settings file administrators install under this name",
    until: "hidden-names",
  },
  {
    match: /infinitary-outlook-mcp\b|pipe\\+infinitary-run-/g,
    why: "the Outlook connector's command, which saved connections and organizations' policies name, and the pipe a running command holds",
    until: "hidden-names",
  },
  {
    match: /mcp__infinitary__|infinitary-(env\.d\.ts|design\b)|@infinitary\/(ui|contracts)/g,
    why: "names an older version's conversations, panels and workspaces hold, still read or tidied away",
    until: "old-versions-gone",
    path: /^(resources\/personal-workspace\/retired-skills\.json|src\/core\/(storage\/sessionReader|personal\/workspace)(\.test)?\.ts|tsconfig\.(node|web)\.json|(electron\.vite|vitest)\.config\.ts)$/,
  },
  {
    match: /(?<=still writes `|was told the older one, `|an older version's name", ")mcp__infinitary__|(?<=\(\?!)mcp__infinitary__|mcp__infinitary__(report|app_command)(?=["|])|(?<=wrote for )mcp__infinitary\b/g,
    why: "an app tool's older name, by the words that say an older version wrote it",
    until: "old-versions-gone",
    path: /^(docs\/hooks\.md|release-notes\/changes\/miko-crew-name-in-the-source\.json|src\/core\/(claude|hooks|placed)\/)/,
  },
  {
    match: /infinitary(?=: \{ (tart|secretHeaders|defaultLevel|compaction|cacheRetention|provider)\b)/g,
    why: "this app's own settings in a person's connection file or a project's devcontainer.json",
    until: "hidden-names",
  },
  { match: /infinitary:\/\//g, why: "a join link, which older phones and computers open", until: "hidden-names" },
  { match: /refs\/infinitary[A-Za-z0-9/-]*/g, why: "git refs saved in people's repositories", until: "hidden-names" },
  { match: /(?<!\b(window|globalThis|bridge)\)?\??|\)\??|\.\.)\.infinitary(-(artifacts|temp|source))?(?![A-Za-z])/g, why: "a folder or marker in people's projects", until: "hidden-names" },
  {
    match: /(?<![A-Za-z0-9])app\.infinitary\.secrets\.approve/g,
    why: "the secrets policy's id on Linux",
    until: "hidden-names",
  },
  {
    match: /Infinitary( Dev)?\.exe\b|MacOS\\?\/Infinitary( Dev)?|(mac-universal|Application Support|(?<!Products\/)Applications)\/Infinitary( Dev)?|Infinitary Dev\b|Infinitary (Safe Storage|Local Dev|Unlock)/g,
    why: "the installed program, its folders and its keychain labels",
    until: "hidden-names",
  },
  {
    // Its process list, its bundle's files, and the system log's name for it.
    match: /\bInfinitary (Helper( \([A-Za-z]+\))?|Background)(?=[."'`) \\,]|$)|\bInfinitary(?= or Infinitary Helper)|(?<=\bprogram: ")Infinitary(?=")|(?<=CFBundleExecutable<\/key><string>)Infinitary\b|(?<=<-)Infinitary(?=\[)|"Infinitary"(?=, "Infinitary Background")|(?<=\bown copy", ")Infinitary(?=")|(?<=\bstandIn = \(version: string, name = "|\binstalledVersion = \(app = ")Infinitary(?=")|(?<=\bGet-Process -Name |\$_\.Name -match '\^\()Infinitary\b/gm,
    why: "the installed Mac app's programs, as its bundle and the system name them",
    until: "hidden-names",
  },
  {
    match: /(%[A-Za-z]+%|Policies|ProgramData|AppData|Roaming|Local|Programs)\\+Infinitary(-group-)?(?!\.lnk)|Infinitary\.(admx|adml)|\/Infinitary\b(?=["'`]?\s*(,|\)|\]|$))(?<=Support\/Infinitary)/gm,
    why: "Windows folders, policy keys and system-wide names",
    until: "hidden-names",
  },
  {
    match: /[Ii]nfinitary-(setup\.|universal\.|\(\.|\.\*|\$\{*\s*[A-Za-z_]|<|\{|"|v?\d|VERSION|\*|alpha\b|v\b|bin\b)[^\s"'`]*|infinitary-(updates|builds)\.json|infinitary\.(deb|rpm|AppImage|desktop|apk|png|mobileconfig)\b/g,
    why: "a release's file and tag names, which installed copies ask for by name",
    until: "hidden-names",
  },
  {
    match: /(\bopt|\/(etc|bin|lib|run|share|sources|apparmor\.d|sudoers\.d|var\/lib)|\.config|Caches|<appData>|appData|Support)\/infinitary(-dev|-updater|-\*)?(\/infinitary)?/g,
    why: "folders the package and the saved data live in",
    until: "hidden-names",
  },
  {
    match: /infinitary-(secrets|basics|review|standby-locks|project-uses|browser|opening|look|keymap|field|start|index|merge|review-pass|discord|hand-back|browser-door|studio|local-key|signing|local\.keychain|updater|queue|batch|story|feedback|triage|recovered|recovery|app-store|host-key|hand-over|claude-settings|test-scratch|fork|shared-card|task-uses|credentials|glance)\b[A-Za-z0-9:/-]*|infinitary-\(basics\|hand-back\)|infinitary\/queue|_infinitary\._tcp|\btmp_infinitary_|\\\.infinitarytask\b|\.git\/infinitary-(in|out)\b|starts with infinitary-(?=,)/g,
    why: "a label, marker or salt saved outside the source, which must still match what was written",
    until: "hidden-names",
  },
  {
    match: /Infinitary-Active\b/g,
    why: "the header an update server counts copies by, which a server already running reads",
    until: "own-services",
  },
  {
    match: /infinitary-(vm|work-hz)\b[A-Za-z0-9.-]*/g,
    why: "two computers' own names",
    until: "hidden-names",
  },
  {
    match: /Infinitary( Dev)?\.app\b/g,
    why: "the installed Mac app",
    until: "hidden-names",
    // The iPhone app's own bundle is named after its target, which is renamed.
    path: /^(?!ios\/|scripts\/[a-z-]*phone|tests\/([a-z]+\/)?phone)/,
  },
  {
    match: /infinitary:[a-z][a-z-]*/g,
    why: "a line an installed copy's script prints and another version's computer reads",
    until: "hidden-names",
  },
  {
    match: /infinitary\.(json|run\.plist|conf|log|sock|css)\b/g,
    why: "a file an administrator or an installed copy keeps under this name",
    until: "hidden-names",
  },
  {
    match: /[A-Za-z0-9_]*com_getinfinitary_app_[A-Za-z]+|@getinfinitary\b|docs-getinfinitary-live/g,
    why: "the app id in the Android helper's exported names, and accounts that are not this project's",
    until: "own-services",
  },
  {
    match: /(lib)?infinitary_tailscale(\.so|\.h)?|infinitary-(phone-link|phone-key|phone-ssh|phone|push|computer-link|crew-update|build\.json|starters\.json|standby-links|tasks|probe|tools|capture|dev|infra|site|ci|lane|wsl|apt|bench|libtailscale|card-alerts|x-release-text|action-gate|source|runs|native|iphone|ios|android|recording|package-check|startup-fixture|windows-machine|word-requester|reset|work|freeze-capture|task-downloads)\b[A-Za-z0-9:.-]*/g,
    why: "a label, key or marker one side writes and another reads, or a machine's own setup",
    until: "hidden-names",
  },
  {
    match: /infinitary\.(loadClock|unitLoadClock|keptAnswers)\b/g,
    why: "a name patched into a library, whose patch is pinned by its hash",
    until: "hidden-names",
  },
  {
    match: /infinitary\.(taskBrowser|contributionPush(Previous)?|checks|cardDraftBase|card-sound|sweep|sign-in-return|phoneHome|test|journey|pinned-handshake|rb)\b[A-Za-z0-9.-]*/g,
    why: "a key saved in a repository, a window or a phone",
    until: "hidden-names",
  },
  {
    match: /infinitary-(crew|task)(-(<[a-z]+>|\$\{[^}]*\}))*(-<n>|-relief)?(\.(slice|scope)\b|-(?=["'`$]))/g,
    why: "the systemd units a computer that runs work groups a crew's programs under",
    until: "hidden-names",
  },
  {
    match: /(?<![A-Za-z0-9_-])infinitary(?![A-Za-z0-9_-])/g,
    why: "the name of a comparison arm in the eval scripts' data",
    until: "never",
    path: /^tests\/claude-code-compare\.test\.ts$/,
    sourceOnly: true,
  },
  {
    match: /\.claude-infinitary(-[A-Za-z0-9*<$\{\}]+)*|x-infinitary-[a-z-]+|infinitary\/(batch|practice|checkout|work|kept|sources)\b/g,
    why: "sign-in folders, headers and branches written before this version",
    until: "hidden-names",
  },
  {
    match: /GetInfinitary\.Policies(\.Infinitary)?|InfinitaryTailscale/g,
    why: "the managed policy's namespace, and the folder a phone keeps its Tailscale sign-in in",
    until: "hidden-names",
  },
  {
    match: /(?<=[A-Z]:\\[^"'`\n]{0,60})Infinitary(?=\\|["'`])|(?<=\$\{parent\}\\\\|\bpolicies\(\s*"HKEY_[A-Z_]+",\s+("Microsoft",\s+)?")Infinitary(?=["`])|(?<=\["Microsoft", ")Infinitary(?="\])|(?<=\bWINDOWS_PROGRAM_DATA, "|\(named, "|"MacOS", "|program-"\), "|join\(dir, ")Infinitary(?=")|(?<=(executableName|productName): )Infinitary$|(?<=parsed\.productName\)\.toBe\(")Infinitary(?=")|(?<=EXPECTED_EXECUTABLE=")Infinitary(?=")|(?<="ShipIt" OR process == ")Infinitary(?=")/gm,
    why: "the installed program's file and folder, and the folder an administrator's policy is read from",
    until: "hidden-names",
  },
  {
    match: /infinitary\.(cardAnswers|firstMateWords|notification-center)\b[A-Za-z0-9.-]*|\binfinitary(Task|Commit)\b/g,
    why: "a key a window or a repository already holds, or a series other systems count by",
    until: "hidden-names",
  },
  {
    match: /(?<=UserName: ")Infinitary(?=")|(?<=Local\\{1,4})Infinitary-group-/g,
    why: "the account name of a saved Windows credential, and a system-wide job's name",
    until: "hidden-names",
    path: /windows|Windows/,
  },
  {
    match: /(?<=\bthat folder's `|\badministrator creates `)Infinitary(?=`)/g,
    why: "the folder an administrator's policy is read from",
    until: "hidden-names",
    path: /^docs\/managed-policy\.md$/,
  },
  {
    match: /infinitary-(?=release|check\b|check-|launch-check|user-data-check|bad\b|build-tools|dmg-check|action-review|inside-job|\\\(slug|apps\b|stage-|install-|fseventsd|attachments|start-again|stacked-|overflow|settled-|range-|move-approvers|move-index-|standby-secrets|temp-v1|lookup|generated-|kept-index|appimage-restart|clearing-|lists\b|person-word|fold\b|computer\b|business|r-X|c-|[a-z]+-scorer|r-)|(?<=dp0)infinitary-(crew-shell|win-launch)|(?<=:-)infinitary(?=\})|(?<=\$RULES\/)infinitary-|(?<=-{4})infinitary\$|infinitary-(?=['"`\s$)]|\$N|$)/gm,
    why: "a scratch folder, a store's label or a helper's file name nobody reads",
    until: "hidden-names",
  },
  {
    match: /[A-Za-z0-9@_.$/-]*infinitary[A-Za-z0-9@_.$/-]*/g,
    why: "a sample name in a test or a recorded fixture, which no build carries",
    until: "never",
    path: /^tests\/|\.(test|spec|browser\.test|integration\.test)\.tsx?$|_test\.go$|\/(src\/(test|androidTest)|Tests|InfinitaryUITests|PhoneTestIdentity)\/|^scripts\/(evals|bench|board)\//,
    broad: true,
    sourceOnly: true,
  },
  {
    match: /(?<![A-Za-z0-9_-])infinitary(?![A-Za-z0-9_-])/g,
    why: "the package's and the command's name, and the folder named after it",
    until: "hidden-names",
    broad: true,
  },
];

/**
 * What only a built package holds: a `whole` file is not read, and a `match`
 * is allowed in the files `file` matches.
 */
export const PACKED: readonly (KeptName & { readonly file: RegExp; readonly whole?: true })[] = [
  {
    file: /(^|\/)(licenses\/[^/]+|LICENSE[^/]*|LICENSES[^/]*|NOTICE)$/,
    whole: true,
    match: /(?!)/g,
    why: "the license files, which name the project this one is based on",
    until: "never",
  },
  {
    file: /\.(js|cjs|mjs)$/,
    match: /release: ?"Infinitary"(?=, ?dev: ?"Infinitary Dev")/g,
    why: "the installed Mac app's file name, which an update still finds",
    until: "hidden-names",
  },
  {
    // The catalog a release build packs holds what `release-notes/` holds in source, where the rules above go by path.
    file: /(^|\/)resources\/release-notes\.json$/,
    match: /(?<=")((ambient-infinitary-name|mcp-requests-name-infinitary|openrouter-names-infinitary|reset-infinitary|restart-infinitary-on-a-computer)(?=")|(now-infinitary|ambient-infinitary-name|reset-infinitary|restart-infinitary-on-a-computer|infinitary-command(-old-name(-warning)?)?)-(dark|light)\.webp(?="))/g,
    why: "a published release note's id or picture name, which the release notes list it by",
    until: "never",
  },
  // The build drops the spaces and the variable names that the source rules for these two read.
  {
    file: /(^|\/)nativeSecrets-[^/]*\.js$/,
    match: /(?<=UserName:")Infinitary(?=")/g,
    why: "the account name of a saved Windows credential",
    until: "hidden-names",
  },
  {
    file: /(^|\/)readPolicy-[^/]*\.js$/,
    match: /(?<=\.join\([\w$]{1,8},")Infinitary(?="\))/g,
    why: "the folder an administrator's policy is read from",
    until: "hidden-names",
  },
  {
    file: /\.exe$/,
    match: /(?<=^InternalName )Infinitary$/g,
    why: "the Windows program's own file name, which electron-builder writes as its internal name",
    until: "hidden-names",
  },
  {
    // Go stores its constants end to end, so another one's last letter can stand before this name.
    file: /infinitary-tailscale(\.exe)?$/,
    match: /infinitary-tailscale(?= \d)/g,
    why: "the network helper's version line, which starts with its file name",
    until: "hidden-names",
  },
];

/** Lowercase names the script renames, each family by its shape. Everything else lowercase stays and is reported. */
export const RENAMED: readonly RegExp[] = [
  // The window's API: window.infinitary, (window as Page).infinitary, and where it is defined or stood in for.
  /(?<=\b(window|globalThis)\)?\??\.|\)\??\.)infinitary\b(?![/-])/g,
  /(?<=(\b(window|globalThis), |\bexposeInMainWorld\()")infinitary(?=")/g,
  /(?<=\bstubGlobal\("window", \{ |\bwindow = \{ |\bas (unknown as )?\{ )infinitary\b/g,
  /\binfinitary(?=\??: (FirstmateApi|unknown|typeof |Partial<|\{( [a-z][A-Za-z]*: |$)))/gm,
  /(?<=\bWindow\[")infinitary(?="\])|(?<=\bbridge\.)infinitary\b/g,
  // A test's own stand-in for that API, kept in a variable of its name.
  /\binfinitary(?= = \{$)|(?<=\.\.\.)infinitary\b(?!-)|\binfinitary(?=\.(cards|releaseNotes|conversation|app\.firstRun)\b)/gm,
  /__infinitaryHost|@infinitary\//g,
  /mcp_+infinitary(_+|\b)|\binfinitary_+(?=[a-z])|\binfinitary\/(?=report|[a-z]+_[a-z]+\b)/g,
  /infinitary-(design|env|code-names|rename|two-spellings|reads-both-names|one-time-move|repository-move|apps-move-docs|work-folder-move|status|run|link|command|labs-signed)\b/g,
  /infinitary\.(org-telemetry|usage-report|task|role|computer|browser|harness|cost|work_kind|shell|heartbeat|audit|policy|error|version|versionName|versionCode|signWith|report|integration|note_progress)\b/g,
  // An audit record's name, and a password run's scratch folder.
  /\binfinitary\.(?=\$\{event\.name\})|(?<=")infinitary-p-(?=")/g,
  /infinitary\.(catalog|iosFixtures|designFixtures|checks)\b/g,
  /infinitary(?=[A-Z])/g,
  // Slugs of headings, notes and pages: "remove-infinitary", "the-addresses-of-infinitarys-own-...".
  /\b(now|app-menu-names|reset|install|remove|get|one|restart|ambient|ambient-default-named|when|the|of|open|close|quit|update|signed-by|an-organization-that-blocks|how)-infinitarys?(-[a-z]+)*\b/g,
  /\binfinitarys?-(could-not|on-your|is|own|careful|identity|app-icon|sentence-lines|security-headers|language-redirects|sitemap|heading-ids|ui-plugin)(-[a-z]+)*\b/g,
  /(mkdtemp(Sync)?|scratchDir|scratch)\([^\n]*infinitary-/g,
  // A test that looks for the scratch folder one of those calls made.
  /infinitary-(here|step|outside|fixture|follow-base|e2e-computer|claude-stub)-/g,
];

const WORD = /infinitary/gi;

/**
 * Text either side of a name the rules look at: more than any rule needs, and
 * little enough that a packed bundle of one long line stays quick to read.
 */
const AROUND = 160;

function covers(pattern: RegExp, text: string, start: number, end: number): boolean {
  for (const match of text.matchAll(pattern)) {
    if (match.index > start) return false;
    if (match[0] && end <= match.index + match[0].length) return true;
  }
  return false;
}

export type Name = { index: number; name: string; kept?: KeptName; renamed: boolean };

export const isHandWritten = (path: string): boolean =>
  HAND_WRITTEN.some((each) => each.path.test(path));

export const isSealed = (path: string): boolean =>
  HAND_WRITTEN.some((each) => each.sealed === true && each.path.test(path));

/**
 * The shown name where only its code form or an escaped space can stand:
 * Swift's module, an Android style, a phone's process in its log, a file or folder, an object's
 * key, a program's argument, a user agent and an address.
 */
const SHOWN_AS_CODE: readonly RegExp[] = [
  /(?<=\bimport )Miko Crew\b/g,
  /(?<=\bTheme\.)Miko Crew\b/g,
  /\bMiko Crew(?=\\?\[[\d\\(]|\|[a-z]+\)\\\[|\\?\/[A-Za-z0-9$<\\]|-universal|\.(app|exe|xcodeproj|xctest|ipa)\b)/g,
  /(?<=[{,] ?)Miko Crew(?=: ['"`{[(])/g,
  /(?<=\bGet-Process -Name )Miko Crew\b/g,
  /(?<=[?&][A-Za-z_]+=)Miko Crew\b/g,
];

/**
 * A pattern's choice of code names that lists the older ones without the one
 * this app writes, so it reads nothing written now.
 */
const ONLY_OLDER_NAMES = /\((?:\?:)?(?:inf\|fm|fm\|inf|infinitary\|firstmate|firstmate\|infinitary)\)/g;

/** Where each shown name stands that the place it is in cannot hold, and each choice without this app's own code name. */
export function misplacedNamesIn(text: string): number[] {
  return [...SHOWN_AS_CODE, ONLY_OLDER_NAMES].flatMap((pattern) => [...text.matchAll(pattern)].map(({ index }) => index)).sort(
    (a, b) => a - b,
  );
}

/** Each old name in a text, with the rule that keeps it or whether it is renamed. */
export function namesIn(text: string, path: string, packed?: PackedFile): Name[] {
  if (!/infinitary/i.test(text)) return [];
  // A bundle holds many source files' names in one, so a source path narrows nothing there.
  const rules = packed
    ? [
        ...PACKED.filter((rule) => !rule.whole && rule.file.test(packed.path)),
        ...KEPT.filter((rule) => !rule.sourceOnly),
      ]
    : KEPT.filter((rule) => !rule.path || rule.path.test(path));
  const names: Name[] = [];
  for (const match of text.matchAll(WORD)) {
    const from = Math.max(0, match.index - AROUND);
    const around = text.slice(from, match.index + match[0].length + AROUND);
    const start = match.index - from;
    const end = start + match[0].length;
    const found = rules.find((rule) => covers(rule.match, around, start, end));
    // A broad rule holds only what no family renames, and never a shown name.
    const wanted =
      (!found || found.broad) &&
      (match[0] === "Infinitary" ||
        RENAMED.some((pattern) => covers(pattern, around, start, end)));
    names.push({
      index: match.index,
      name: match[0],
      ...(found && !wanted ? { kept: found } : {}),
      renamed: wanted === true,
    });
  }
  return names;
}

/**
 * The code names' short spelling, `inf` to `miko` (src/shared/codeNames.ts):
 * channels, card hooks and classes, the bridge object and branch names. A
 * record's own key, INF-1234, is neither.
 */
const SHORT: readonly RegExp[] = [
  // inf:cards, <"inf:watch">, `inf:${name}`, /^inf:/
  /(?<![A-Za-z0-9_./-])inf(?=:(?:[a-z$<*{[(/]))/g,
  // data-inf-action, --inf-gap, .inf-mono, "inf-scratch-", text/inf-held
  /(?<![A-Za-z0-9])inf(?=-(?:[a-z$<*{[(]|["'`]))/g,
  // dataset.infAction, infWriteIn, __infHost
  /(?<![A-Za-z0-9])inf(?=[A-Z][a-z])/g,
  // inf/branch-name, refs/heads/inf/
  /(?<![A-Za-z0-9_-])inf(?=\/(?:[a-z0-9$<{*(]|["'`\s]|$))/gm,
  // The same in an address or a pattern: branch=inf%2Fmeter, /^inf\//
  /(?<=%2F|=)inf(?=%2F)|(?<=\^)inf(?=\\\/)/g,
  // window.inf, inf.action(...)
  /(?<=\b(?:window|globalThis|win)\??\.)inf\b/g,
  // A test's stand-in for the bridge: Window & { inf: unknown }, { inf: { action, state } }
  /(?<=^ +)inf(?=: (?:unknown;|\{\n +(?:action\b|\/\/ Activity is its own tab)))/gm,
  // (window as { inf?: Bridge }).inf, (window).inf, /inf\.stage/
  /(?<=\)\.)inf\b|(?<=\{ )inf(?=\??: )|(?<=\bconst )inf(?= = (?:await|\(window) )|(?<![A-Za-z0-9_$/-])inf(?=\\+\.(?:action|stage)\b)/g,
  /(?<![A-Za-z0-9_$/-])inf(?=\??\.(?:action|stage|expand|expanded|subscribe|picture|bytes|data|onTheme|fetch|onState|birthState|theme|state|store|onStore|name|id|version)\b)/g,
  // const { inf } = window, page.inf, "inf" in data && data.inf === "swipes"
  /(?<=\bconst \{ )inf(?= \} = )|(?<=\bpage\.)inf\b|(?<=")inf(?=" in data\b)|(?<=\bdata\.)inf\b/g,
];

/** Files whose short names are records of what older versions sent or of a library's own. */
const KEPT_SHORT: readonly RegExp[] = [/^patches\//, /^pnpm-lock\.yaml$/];

/** Where the docs, a test of an older window and a phone's test of an ask any version reads name an older spelling, by the phrase around it. */
const OLDER_SPELLING =
  /Infinitary's `inf:cards`|`window\.inf` and `window\.fm`|an older hook - `data-inf-action`|an `inf-mono` class|as string\) === "inf:cards"|"inf:cards:close" as|"channel" to "inf:standby:take-over"|data-inf-action="go" class="inf-row"/g;

/**
 * The names of a card's form fields, `until` old-versions-gone: a card opened
 * in an older version, and an older window or phone, holds and sends them, so
 * a renamed one would lose the person's answer. The classes and hooks beside
 * them (`miko-build-row`) are drawn anew with each body and are renamed.
 */
const FIELD_NAME =
  /^inf-(?:allow-|secret-allow-|accepted-gaps|standing-yes|build-always-|(?:build|run)-(?=["'`$[]|[0-9a-f]{6}))/;

/** Where each short code name starts that the script renames. */
export function shortNamesIn(text: string, path: string): number[] {
  if (!text.includes("inf") || KEPT_SHORT.some((rule) => rule.test(path))) return [];
  const found = new Set<number>();
  const older = [...text.matchAll(OLDER_SPELLING)].map(({ index, 0: phrase }) => ({
    from: index,
    to: index + phrase.length,
  }));
  for (const pattern of SHORT)
    for (const match of text.matchAll(pattern))
      if (
        !FIELD_NAME.test(text.slice(match.index, match.index + 24)) &&
        !older.some(({ from, to }) => match.index >= from && match.index < to)
      )
        found.add(match.index);
  return [...found].sort((a, b) => a - b);
}

/** The one-letter-case form of the family: `inf` is `miko` wherever `shortNamesIn` finds it. */
export function renameShort(text: string, path: string): string {
  let out = "";
  let from = 0;
  for (const index of shortNamesIn(text, path)) {
    out += `${text.slice(from, index)}miko`;
    from = index + 3;
  }
  return out + text.slice(from);
}
