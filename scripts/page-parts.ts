import { createHash } from "node:crypto";

/** A docs page's part: the page's start, or a heading and what follows it up to the next heading. */
export type PagePart = { heading: string | null; text: string };

/** A page split before each heading of any level; a heading inside a code block is none. */
export function pageParts(text: string): PagePart[] {
  const parts: { heading: string | null; lines: string[] }[] = [{ heading: null, lines: [] }];
  let fenced = false;
  for (const line of text.split("\n")) {
    if (line.startsWith("```")) fenced = !fenced;
    const heading = fenced ? null : /^#{1,6} (.*)$/.exec(line);
    if (heading) parts.push({ heading: heading[1] ?? "", lines: [] });
    parts.at(-1)?.lines.push(line);
  }
  return parts.map(({ heading, lines }) => ({ heading, text: lines.join("\n") }));
}

/** What a translated page records of the English part it was written from. */
export function partFingerprint(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}
