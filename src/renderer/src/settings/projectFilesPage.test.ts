import { readFileSync } from "node:fs";
import { BRAND_REPOSITORY_PAGE } from "@shared/brand";
import { describe, expect, it } from "vitest";
import { projectFilesPage } from "./ProjectFilesLink";

/**
 * Learn more, beside a setting or an automation that comes from a
 * repository's `.infinitary` folder, opens the Project files page at the
 * section that explains it (the ask: "do we not have any documentation that
 * explains to users how to use the shared config files in .infinitary?").
 * The fork has no docs site, so the page is the repository's English one; an
 * English heading's id is its words in lowercase joined by hyphens.
 */

const PAGE = `${BRAND_REPOSITORY_PAGE}/blob/main/docs-site/src/content/docs/project-files.md`;

function sectionOf(address: URL): string | undefined {
  const path = address.pathname.split("/blob/main/")[1] ?? "";
  const page = readFileSync(new URL(`../../../../${path}`, import.meta.url), "utf8");
  const id = address.hash.slice(1);
  const heading = page.split("\n").find(
    (line) =>
      line.startsWith("## ") &&
      line
        .replace(/^#+\s*/, "")
        .toLowerCase()
        .replace(/\s+/g, "-") === id,
  );
  if (!heading) return undefined;
  const section = page.slice(page.indexOf(heading));
  const next = section.slice(1).search(/\n## /);
  return next < 0 ? section : section.slice(0, next + 1);
}

describe("the project files Learn more link", () => {
  it("names the repository's page", () => {
    expect(projectFilesPage("settings")).toBe(`${PAGE}#settings`);
    expect(projectFilesPage("automations")).toBe(`${PAGE}#automations`);
  });

  it("lands on the section that shows each file", () => {
    expect(sectionOf(new URL(projectFilesPage("settings")))).toContain('"requireChecks": true');
    expect(sectionOf(new URL(projectFilesPage("automations")))).toContain(
      "project-rule.schema.json",
    );
  });
});
