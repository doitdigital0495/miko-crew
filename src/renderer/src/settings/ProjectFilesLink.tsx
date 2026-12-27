import * as m from "@shared/i18n/messages.generated";
import { userDocsPage } from "@shared/sitePages";

/** Where a person reads how a repository's `.infinitary` folder works. */
export function projectFilesPage(section: "settings" | "automations"): string {
  return userDocsPage("project-files", section);
}

/**
 * Learn more, after a line saying a value comes from a repository's own
 * files: opens the repository's Project files page at its section. An anchor
 * rather than a button so it reads as part of the sentence, and Tab and
 * Enter reach it like any link.
 */
export function ProjectFilesLink({ section }: { section: "settings" | "automations" }) {
  const page = projectFilesPage(section);
  return (
    <a
      href={page}
      data-project-files-link={section}
      onClick={(event) => {
        event.preventDefault();
        void window.mikocrew.app.openExternal(page).catch(() => {});
      }}
      style={{ color: "var(--accent)", textDecoration: "underline", textUnderlineOffset: 2 }}
    >
      {m.projectFilesLearnMore()}
    </a>
  );
}
