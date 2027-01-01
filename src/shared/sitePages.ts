import { BRAND_RELEASE_PAGE, BRAND_REPOSITORY_PAGE } from "./brand.ts";

/**
 * Pages of the project that the desktop app or the phone opens, all in the fork's own repository (docs/fork-brand.md,
 * "Links"). The privacy statement is English only: the repository holds one copy, so a language's own address would not
 * answer.
 */
export const PRIVACY_POLICY_PAGE = `${BRAND_REPOSITORY_PAGE}/blob/main/PRIVACY.md`;
/** Where a person gets the app for their computer, which the phone's first screen names. */
export const DOWNLOADS_PAGE = BRAND_RELEASE_PAGE;
/**
 * Miko Crew for iPhone and iPad on the App Store, which About in the iPhone's Settings opens. The address names no
 * country, so Apple sends each visitor to their own country's store.
 */
export const APP_STORE_PAGE = "https://apps.apple.com/app/infinitary/id6838484382";
/**
 * Where a phone gets Miko Crew, which the desktop's phone panel draws as its one code and `infinitary link --phone`
 * prints. The fork has no page of its own that sends each phone to its store, so this is the App Store's; an Android
 * phone gets its app from the release page (docs/fork-brand.md, "Service addresses and rollbacks").
 */
export const GET_APP_PAGE: string = APP_STORE_PAGE;
/**
 * Miko Crew for Android phones on Google Play. The address names no country or language, so Google Play shows each
 * visitor their own.
 */
export const GOOGLE_PLAY_PAGE =
  "https://play.google.com/store/apps/details?id=com.getinfinitary.app";
/** Where a person asks for help: the fork's own issues, never the project it was made from (docs/fork-brand.md, "Links"). */
export const HELP_ADDRESS = `${BRAND_REPOSITORY_PAGE}/issues`;
/**
 * A page of the repository's own docs folder and one of its sections. The pages are English only and name the
 * section by its heading's id.
 */
export function repositoryDocsPage(page: string, section: string): string {
  return `${BRAND_REPOSITORY_PAGE}/blob/main/docs/${page}.md#${section}`;
}
/**
 * A page of the user documentation and one of its sections, read in the repository since the fork has no docs site.
 * The repository's page is the English one, whatever language the window speaks.
 */
export function userDocsPage(page: string, section: string): string {
  return `${BRAND_REPOSITORY_PAGE}/blob/main/docs-site/src/content/docs/${page}.md#${section}`;
}
