import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const ADDRESS = /(?<![\w.-])(?:[a-z0-9-]+\.)*getinfinitary\.com\b|infinitary-labs[:/][a-z0-9_.-]+|kunchenguid\/(?:tap\b|homebrew-tap\b|no-mistakes\b)|id6838484382|x\.com\/getinfinitary\b/gi;

type Reason = "weekly-sync" | "phone-cutover" | "legacy-read" | "disabled-upstream-tooling" | "refusal" | "test-fixture";
type Exception = readonly [path: string, address: string, reason: Reason];

// A real use belongs to the weekly sync or the still-pending phone cutover.
// Legacy literals elsewhere must be inert for the fork: guards, isolated
// fixtures, or upstream workflows and release tools the fork does not enable.
const EXCEPTIONS: readonly Exception[] = [
  [".infinitary/rules/upstream-sync.md", "infinitary-labs/infinitary-apps", "weekly-sync"],
  ["src/shared/phonePush.ts", "push.getinfinitary.com", "phone-cutover"],
  ["src/shared/sitePages.ts", "id6838484382", "phone-cutover"],
  ["android/kit/src/main/kotlin/com/getinfinitary/kit/PhoneContract.generated.kt", "push.getinfinitary.com", "phone-cutover"],
  ["android/kit/src/main/kotlin/com/getinfinitary/kit/PhoneContract.generated.kt", "id6838484382", "phone-cutover"],
  ["ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneContract.generated.swift", "push.getinfinitary.com", "phone-cutover"],
  ["ios/MikoCrew/MikoCrewKit/Sources/MikoCrewKit/PhoneContract.generated.swift", "id6838484382", "phone-cutover"],
  ["src/core/update/updateChannels.ts", "infinitary-labs/homebrew-tap", "legacy-read"],
  ["src/core/update/updateChannels.ts", "infinitary-labs/tap", "legacy-read"],
  ["src/core/update/updateChannels.ts", "kunchenguid/homebrew-tap", "legacy-read"],
  ["src/core/update/updateChannels.ts", "kunchenguid/tap", "legacy-read"],
  ["src/shared/releaseTracking.ts", "x.com/getinfinitary", "disabled-upstream-tooling"],
  ["scripts/fork-release.ts", "infinitary-labs/infinitary-apps", "refusal"],
  ["scripts/fork-release.ts", "downloads.getinfinitary.com", "refusal"],
  [".github/workflows/verify.yml", "infinitary-labs/infinitary", "legacy-read"],
  ["scripts/old-names.ts", "infinitary-labs/firstmate-3000-archive", "legacy-read"],
  ["scripts/check-installed-updates.mjs", "downloads.getinfinitary.com", "test-fixture"],
  ["scripts/check-update-from-alpha.mjs", "downloads.getinfinitary.com", "test-fixture"],
  ["scripts/generate-phone-scene.ts", "infinitary-labs/infinitary", "test-fixture"],
  ["scripts/generate-project-file-schemas.ts", "docs.getinfinitary.com", "disabled-upstream-tooling"],
  ["scripts/intake-labels.mjs", "infinitary-labs/infinitary-apps", "disabled-upstream-tooling"],
  ["scripts/intake/draft-check.mjs", "infinitary-labs/infinitary-apps", "disabled-upstream-tooling"],
  ["scripts/intake/draft-check.mjs", "docs.getinfinitary.com", "disabled-upstream-tooling"],
  ["scripts/linux-recipes.ts", "infinitary-labs/homebrew-tap", "disabled-upstream-tooling"],
  ["scripts/phone-release-archive.ts", "infinitary-labs/infinitary", "disabled-upstream-tooling"],
  ["scripts/app-store.ts", "docs.getinfinitary.com", "disabled-upstream-tooling"],
  ["scripts/release-announce.ts", "docs.getinfinitary.com", "disabled-upstream-tooling"],
  ["scripts/release-announce.ts", "getinfinitary.com", "disabled-upstream-tooling"],
  ["scripts/build-share-page.ts", "share.getinfinitary.com", "disabled-upstream-tooling"],
  ["scripts/build-share-page.ts", "share-frame.getinfinitary.com", "disabled-upstream-tooling"],
  ["scripts/languageSites.json", "infinitary-labs/tap", "test-fixture"],
  ["scripts/intake/reproduce/crafted.json", "infinitary-labs/internal", "test-fixture"],
  ["scripts/intake/reproduce/lab.mjs", "infinitary-labs/reproduce-lab", "disabled-upstream-tooling"],
  ["scripts/intake/reproduce/planted.mjs", "infinitary-labs/infinitary-apps", "disabled-upstream-tooling"],
  ["scripts/intake/reproduce/lab/reproduce-one.yml", "infinitary-labs/infinitary-apps", "disabled-upstream-tooling"],
  ["scripts/intake/reproduce/lab/reproduce.yml", "infinitary-labs/infinitary-apps", "disabled-upstream-tooling"],
  ["packaging/app-store/app-review.config.json", "infinitary-labs/infinitary-apps", "disabled-upstream-tooling"],
  ["packaging/app-store/app-review.config.json", "docs.getinfinitary.com", "disabled-upstream-tooling"],
  ["packaging/phone-release-archive.json", "infinitary-labs/infinitary", "disabled-upstream-tooling"],
  [".github/workflows/app-store-preflight.yml", "infinitary-labs/infinitary-apps", "disabled-upstream-tooling"],
  [".github/workflows/app-store-watch.yml", "infinitary-labs/infinitary-apps", "disabled-upstream-tooling"],
  [".github/workflows/app-store.yml", "infinitary-labs/infinitary-apps", "disabled-upstream-tooling"],
  [".github/workflows/contributor-agreement.yml", "infinitary-labs/infinitary-apps", "disabled-upstream-tooling"],
  [".github/workflows/docs-site-publish.yml", "infinitary-labs/infinitary-apps", "disabled-upstream-tooling"],
  [".github/workflows/docs-site-publish.yml", "docs.getinfinitary.com", "disabled-upstream-tooling"],
  [".github/workflows/mac-installer.yml", "infinitary-labs/infinitary", "disabled-upstream-tooling"],
  [".github/workflows/release-announce.yml", "infinitary-labs/infinitary-apps", "disabled-upstream-tooling"],
  [".github/workflows/release.yml", "infinitary-labs/infinitary", "disabled-upstream-tooling"],
  [".github/workflows/release.yml", "infinitary-labs/infinitary-apps", "disabled-upstream-tooling"],
  [".github/workflows/release.yml", "infinitary-labs/homebrew-tap", "disabled-upstream-tooling"],
  [".github/workflows/release.yml", "infinitary-labs/tap", "disabled-upstream-tooling"],
  [".github/workflows/release.yml", "kunchenguid/homebrew-tap", "disabled-upstream-tooling"],
  [".github/workflows/republish-casks.yml", "infinitary-labs/homebrew-tap", "disabled-upstream-tooling"],
  [".github/workflows/republish-casks.yml", "infinitary-labs/infinitary-apps", "disabled-upstream-tooling"],
  ["scripts/android-soak-check.ts", "diagnostics.getinfinitary.com", "disabled-upstream-tooling"],
  ["scripts/android-soak-check.ts", "infinitary-labs/infinitary-apps", "disabled-upstream-tooling"],
  ["scripts/evals/discordFeedback.ts", "docs.getinfinitary.com", "disabled-upstream-tooling"],
  ["scripts/evals/discordFeedbackCases.ts", "getinfinitary.com", "disabled-upstream-tooling"],
  ["scripts/evals/discordFeedbackCases.ts", "docs.getinfinitary.com", "disabled-upstream-tooling"],
  ["scripts/evals/outside-review-live.ts", "infinitary-labs/infinitary-apps", "disabled-upstream-tooling"],
  ["scripts/intake/feedback-check.mjs", "getinfinitary.com", "disabled-upstream-tooling"],
  ["scripts/intake/public-release.mjs", "infinitary-labs/infinitary-apps", "disabled-upstream-tooling"],
  ["scripts/intake/rule-text.mjs", "getinfinitary.com", "disabled-upstream-tooling"],
  ["scripts/intake/rule-text.mjs", "docs.getinfinitary.com", "disabled-upstream-tooling"],
  ["scripts/registry/adds.mjs", "share.getinfinitary.com", "disabled-upstream-tooling"],
  [".github/workflows/android-soak.yml", "infinitary-labs/infinitary-apps", "disabled-upstream-tooling"],
  [".github/workflows/intake-closing.yml", "infinitary-labs/infinitary-apps", "disabled-upstream-tooling"],
  [".github/workflows/intake-thank-yous.yml", "infinitary-labs/infinitary-apps", "disabled-upstream-tooling"],
];
const allowed = new Set(EXCEPTIONS.map(([path, address]) => `${path}:${address}`));
const scope = /^(?:src\/|scripts\/|infra\/|packaging\/|android\/|ios\/|\.github\/(?:workflows|actions|ISSUE_TEMPLATE)\/|\.infinitary\/|electron(?:-builder|\.vite)|package\.json$)/;
const executable = /\.(?:[cm]?[jt]sx?|ya?ml|json|sh|ps1|py|rb|kt|kts|swift|xml|txt|nsi|nsh|go|toml|gradle|html|desktop|plist|conf)$/;
const nonProduct = /(?:^|\/)(?:[Tt]ests?|androidTest|testFixtures|fixtures|vendor|contract-revisions)\/|\.(?:test|spec)\./;

export function unlistedAddresses(path: string, text: string): string[] {
  const addresses = new Set(Array.from(text.replace(/\\(?=\.)/g, "").matchAll(ADDRESS), (hit) =>
    hit[0].toLowerCase().replace(/[:.]+$/, ""),
  ));
  return [...addresses].filter((address) => !allowed.has(`${path}:${address}`));
}

export function checkAddresses(root = ROOT): string[] {
  const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
  }).split("\0");
  return [...new Set(files)].flatMap((path) => {
    if (!scope.test(path) || nonProduct.test(path) || path === "scripts/own-addresses.ts" ||
      !(executable.test(path) || path.startsWith(".infinitary/rules/"))) return [];
    const file = join(root, path);
    if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) return [];
    return unlistedAddresses(path, readFileSync(file, "utf8")).map((address) => `${path}: ${address}`);
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const unlisted = checkAddresses(process.argv[2]);
  if (unlisted.length) {
    console.error(`Unlisted upstream addresses:\n${unlisted.join("\n")}`);
    process.exitCode = 1;
  } else console.log("No unlisted upstream addresses in app, installer or workflow inputs.");
}
