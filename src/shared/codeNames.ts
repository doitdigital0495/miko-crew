import type { BuildFlavor } from "./userDataFolders";

/**
 * Code names in every spelling this app has had (docs/fork-brand.md, "Code
 * names"): `fm` is Firstmate 3000's, `inf` Infinitary's and `miko` Miko
 * Crew's. This build writes its own and reads all three, so a computer, a
 * phone, a panel or a saved card from an older version keeps working. No
 * person reads them: they name channels on the connection, card hooks, panel
 * imports and the background service a system keeps.
 *
 * Oldest first: a peer that does not read this build's spelling is written
 * the newest one it does (`spellingFor`). A name spelled out in full takes
 * the long form: `window.mikocrew`, `@mikocrew/ui`.
 */
export const SPELLINGS = ["fm", "inf", "miko"] as const;
export type Spelling = (typeof SPELLINGS)[number];

/** Where two spellings of one name meet, the newest is the one that counts. */
export const NEWEST_FIRST: readonly Spelling[] = [...SPELLINGS].reverse();

/** The spelling this build writes its code names in: channels, card hooks, panel modules. */
export const OWN_SPELLING: Spelling = "miko";

/**
 * The spellings a system has known the app by: its data folders, the folder
 * a computer keeps its work in, and its background service's label
 * (`APP_IDENTITIES`). Fewer than the code names': an installed copy keeps
 * Infinitary's until the one-time move brings its data over
 * (src/core/folderMove/).
 */
export const IDENTITY_SPELLINGS = ["fm", "inf"] as const satisfies readonly Spelling[];
export type IdentitySpelling = (typeof IDENTITY_SPELLINGS)[number];

/** This build's identity as a system knows it. */
export const OWN_IDENTITY: IdentitySpelling = "inf";

/** The spelling every version reads: a version from before the first rename knows only it. */
export const FIRST_SPELLING: Spelling = "fm";

export const LONG_SPELLING: Readonly<Record<Spelling, string>> = {
  fm: "firstmate",
  inf: "infinitary",
  miko: "mikocrew",
};

/**
 * Names that keep one spelling for good: the orders a home of any version
 * asks a computer to bring it up to date (docs/devices.md, "Updating over the
 * connection" and "Downloading over the connection"), and to restart
 * (docs/devices.md, "Restarting"). `/firstmate`, where
 * that computer then gets the home's app, is a path rather than a channel
 * and keeps its name the same way.
 */
export const FROZEN_CHANNELS: ReadonlySet<string> = new Set([
  "fm:firstmate:update",
  "fm:firstmate:update-download",
  "fm:firstmate:update-progress",
  "fm:firstmate:restart",
]);

function spellingOfChannel(channel: string): Spelling | undefined {
  return SPELLINGS.find((spelling) => channel.startsWith(`${spelling}:`));
}

/**
 * A channel as `spelling` writes it. A frozen channel, or one in no known
 * spelling, is returned as it is.
 */
export function channelIn(channel: string, spelling: Spelling): string {
  const from = spellingOfChannel(channel);
  if (!from || from === spelling) return channel;
  const name = channel.slice(from.length + 1);
  // A frozen channel, or its name in another spelling, which is not that channel.
  return FROZEN_CHANNELS.has(`${FIRST_SPELLING}:${name}`) ? channel : `${spelling}:${name}`;
}

export function ownChannel(channel: string): string {
  return channelIn(channel, OWN_SPELLING);
}

/**
 * The spelling to write on a link whose greeting says no spellings, between
 * two copies and from a phone to a copy: every version that has those links
 * reads it, and a version from before Miko Crew reads no other.
 */
export const COPY_LINK_SPELLING: Spelling = "inf";

const appToolServer = (spelling: Spelling) => `mcp__${LONG_SPELLING[spelling]}`;

/** Whether Claude Code's name for a tool is one of the app's own, in any spelling: `mcp__mikocrew__report`. */
export function namesAppTool(tool: string): boolean {
  return SPELLINGS.some((spelling) => tool.startsWith(`${appToolServer(spelling)}__`));
}

/**
 * The names to read one of the app's own tools by under a rule a person or
 * an organization saved (docs/hooks.md, "The wire"), newest first, so a rule
 * saved before a rename covers the calls it always did. Only the spellings
 * the rule itself writes count, however it groups them, so a rule that
 * leaves the app's tools out by an older name still leaves them out; a rule
 * that writes none is read by each. Any other tool has its one name.
 */
export function appToolNamesFor(rule: string, tool: string): string[] {
  const own = `${appToolServer(OWN_SPELLING)}__`;
  if (!tool.startsWith(own)) return [tool];
  const written = NEWEST_FIRST.filter((spelling) => rule.includes(LONG_SPELLING[spelling]));
  return (written.length > 0 ? written : NEWEST_FIRST).map(
    (spelling) => `${appToolServer(spelling)}__${tool.slice(own.length)}`,
  );
}

/** Whether a rule writes the app's current name, which a computer of an older version covers none of its own tools by. */
export function writesOwnName(rule: string): boolean {
  return rule.includes(LONG_SPELLING[OWN_SPELLING]);
}

/**
 * Served instructions as a computer of an older version serves the tools
 * they name: under the server's older name, which is the only one a model
 * there can call.
 */
export function appToolsNamedIn(instructions: string, spelling: Spelling): string {
  const own = LONG_SPELLING[OWN_SPELLING];
  return instructions.replace(
    // i18n-exempt: matches the words a model is served before the server's name.
    new RegExp(`(?<=\\bmcp__)${own}(?=__)|(?<=\\btool server named )${own}\\b`, "g"),
    LONG_SPELLING[spelling],
  );
}

/** The spellings a hello or welcome says its side reads, of those this build knows. */
export function readSpellings(said: readonly string[] | undefined): Spelling[] | undefined {
  return said?.filter((spelling): spelling is Spelling =>
    (SPELLINGS as readonly string[]).includes(spelling),
  );
}

/**
 * The spelling to write to the other side of a connection: `speaks`, when
 * that side said it reads it, otherwise the newest older one it reads, or
 * the first spelling, which every version reads. A side that said nothing
 * reads only the first.
 */
export function spellingFor(
  peerReads: readonly Spelling[] | undefined,
  speaks: Spelling = OWN_SPELLING,
): Spelling {
  const reads = peerReads ?? [FIRST_SPELLING];
  const older = SPELLINGS.slice(0, SPELLINGS.indexOf(speaks) + 1);
  return older.findLast((spelling) => reads.includes(spelling)) ?? FIRST_SPELLING;
}

const own = OWN_SPELLING;
/**
 * The own-spelled code names a body holds, each by the place that makes it
 * one: in words the same letters are a name, such as `miko-crew` or a
 * computer called `miko-worker-2`, and stay.
 */
const MARKUP: readonly RegExp[] = [
  new RegExp(`(?<=\\bdata-)${own}(?=-[a-z])`, "g"),
  new RegExp(`(?<=(?<![A-Za-z0-9_-])--)${own}(?=-[a-z])`, "g"),
  new RegExp(`(?<=\\bdataset\\.)${own}(?=[A-Z])`, "g"),
  new RegExp(`(?<=\\bclass(?:Name)?\\s*=\\s*(?:"[^"]*|'[^']*))\\b${own}(?=-[a-z])`, "g"),
  new RegExp(`(?<=(?<![A-Za-z0-9_/-])\\.)${own}(?=-[a-z])`, "g"),
  new RegExp(`(?<=(["'\`]))${own}(?=-(?!crew\\b)[a-z-]+\\1)`, "g"),
  new RegExp(`(?<=\\bwindow\\??\\.)${own}(?=Action\\b|\\b)`, "g"),
  new RegExp(
    `(?<![A-Za-z0-9_$./@-])${own}(?=\\??\\.(?:action|stage|expand|expanded|subscribe|picture|data|bytes|fetch|name|id|theme|onTheme|state|onState|birthState|store|onStore)\\b)`,
    "g",
  ),
];

/**
 * A card's body as a window or phone of an older version reads it: its
 * hooks, stylesheet classes and bridge calls in that version's spelling. A
 * body saved in an older spelling is left as it is, since every later
 * version reads it.
 */
export function cardMarkupIn(body: string, spelling: Spelling): string {
  if (spelling === own || !body.includes(own)) return body;
  return MARKUP.reduce((text, pattern) => text.replace(pattern, spelling), body);
}

/**
 * Every spelling as one regular expression group, for a reader of saved
 * markup: a body keeps the spelling of the version that wrote it.
 */
export const ANY_SPELLING = `(?:${SPELLINGS.join("|")})`;

/** Whether markup may hold the hook `name` in any spelling: the cheap look before a full read. */
export function mentionsHook(html: string, name: string): boolean {
  return SPELLINGS.some((spelling) => html.includes(`data-${spelling}-${name}`));
}

/** A card hook's attribute in every spelling, this build's first: `data-miko-action`, `data-inf-action`, `data-fm-action`. */
export function hookAttributes(name: string): string[] {
  return NEWEST_FIRST.map((spelling) => `data-${spelling}-${name}`);
}

export function hasHook(
  attribs: Readonly<Record<string, string>> | undefined,
  name: string,
): boolean {
  return hookValue(attribs, name) !== undefined;
}

export function hookValue(
  attribs: Readonly<Record<string, string>> | undefined,
  name: string,
): string | undefined {
  if (!attribs) return undefined;
  for (const attribute of hookAttributes(name))
    if (Object.hasOwn(attribs, attribute)) return attribs[attribute];
  return undefined;
}

export function hookSelector(name: string): string {
  return hookAttributes(name)
    .map((attribute) => `[${attribute}]`)
    .join(",");
}

/** Whether a `class` attribute holds the stylesheet's class in any spelling: `miko-pictures`, `inf-pictures`, `fm-pictures`. */
export function hasHookClass(classes: string | undefined, name: string): boolean {
  const tokens = (classes ?? "").split(/\s+/);
  return SPELLINGS.some((spelling) => tokens.includes(`${spelling}-${name}`));
}

/**
 * A host module a panel imports, as this build names it: `@firstmate/ui`
 * is `@mikocrew/ui`. A module in no known spelling is returned as it is.
 */
export function ownHostModule(specifier: string): string {
  for (const spelling of SPELLINGS) {
    const scope = `@${LONG_SPELLING[spelling]}/`;
    if (specifier.startsWith(scope))
      return `@${LONG_SPELLING[OWN_SPELLING]}/${specifier.slice(scope.length)}`;
  }
  return specifier;
}

/**
 * Each spelling's app as a system knows it: its Mac bundle id, and its Mac
 * app's name for each flavor. Infinitary's are the
 * captain's (FI3-1720's answers: `com.getinfinitary.infinitary`, with `.dev`
 * for development), which this build takes (`OWN_IDENTITY`).
 */
export const APP_IDENTITIES: Readonly<
  Record<IdentitySpelling, { bundleId: string; app: Readonly<Record<BuildFlavor, string>> }>
> = {
  fm: {
    bundleId: "com.kunchenguid.firstmate3000",
    app: { release: "Firstmate 3000", dev: "Firstmate 3000 Dev" },
  },
  inf: {
    bundleId: "com.getinfinitary.infinitary",
    // i18n-exempt: the installed app's file names, not words.
    app: { release: "Infinitary", dev: "Infinitary Dev" },
  },
};

/**
 * The background work's label for a spelling's app (docs/helper.md, "In the
 * background"): its bundle id, `.dev` for the development flavor, then
 * `.work`. One per flavor, so a development copy never stands in for the
 * installed one.
 */
export function workLabelOf(spelling: IdentitySpelling, flavor: BuildFlavor): string {
  const { bundleId } = APP_IDENTITIES[spelling];
  return `${bundleId}${flavor === "dev" ? ".dev" : ""}.work`;
}

/**
 * This build's app id for its flavor: the bundle id, `.dev` for the
 * development flavor, as `appId` in electron-builder.yml and
 * electron-builder.dev.yml. Windows names the app by it (its App User Model
 * ID), which its Start menu entry carries and its notifications need.
 */
export function appIdOf(flavor: BuildFlavor): string {
  return `${APP_IDENTITIES[OWN_IDENTITY].bundleId}${flavor === "dev" ? ".dev" : ""}`;
}

/**
 * The label of the service `infinitary start-at-boot` sets up (docs/run.md,
 * "Starting at boot"): this app's bundle id, `.dev` for the development
 * flavor, then `.run`, beside the work's `.work`.
 */
export function runLabelOf(flavor: BuildFlavor): string {
  return `${appIdOf(flavor)}.run`;
}

/** Every label a background of this flavor may be kept under, this build's first. */
export function workLabels(flavor: BuildFlavor): string[] {
  return [OWN_IDENTITY, ...IDENTITY_SPELLINGS.filter((spelling) => spelling !== OWN_IDENTITY)].map(
    (spelling) => workLabelOf(spelling, flavor),
  );
}

export function spellingOfMacApp(
  bundleName: string,
  flavor: BuildFlavor,
): IdentitySpelling | undefined {
  return IDENTITY_SPELLINGS.find(
    (spelling) => `${APP_IDENTITIES[spelling].app[flavor]}.app` === bundleName,
  );
}
