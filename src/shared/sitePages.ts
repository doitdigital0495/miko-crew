import releaseSource from "../../packaging/release-source.json" with { type: "json" };
import { BRAND_RELEASE_PAGE, BRAND_REPOSITORY_PAGE } from "./brand.ts";

/**
 * Pages of the project that the desktop app or the phone opens, all in the fork's own repository (docs/fork-brand.md,
 * "Links"). The privacy statement is English only: the repository holds one copy, so a language's own address would not
 * answer.
 */
export const PRIVACY_POLICY_PAGE = `${BRAND_REPOSITORY_PAGE}/blob/main/PRIVACY.md`;
/** Where a person gets the app for their computer, which the phone's first screen names. */
export const DOWNLOADS_PAGE = BRAND_RELEASE_PAGE;
export const ANDROID_DOWNLOAD_PAGE = new URL("android/miko-crew.apk", releaseSource.downloadBase)
  .href;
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
