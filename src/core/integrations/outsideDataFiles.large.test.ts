import { writeFileSync } from "node:fs";
import type * as Files from "node:fs/promises";
import { join } from "node:path";
import { fenced } from "@shared/outsideData";
import { expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { dueIn, dueRule } from "./outsideDataFiles";

// The real reads, with each file's size told as 2 GiB more than a test writes.
vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof Files>();
  return {
    ...real,
    stat: async (path: string) => {
      const facts = await real.stat(path);
      facts.size += 2 ** 31;
      return facts;
    },
  };
});

// INA-729, the captain's "Clean them too": due words go from a conversation over 2 GiB as well.
it("finds the due words of a conversation over 2 GiB", async () => {
  const read = Date.UTC(2026, 10, 1);
  const words = fenced("Payment is due by Nov 4.", {
    label: "google-data",
    value: "6b1f0c9e2a4d7385",
    at: read,
  });
  const file = join(scratchDir("miko-crew-outside-large-"), "session.jsonl");
  const line = (content: string) =>
    `${JSON.stringify({ type: "user", message: { role: "user", content } })}\n`;
  writeFileSync(file, line("Answer Lena.") + line(words));
  const rule = dueRule([{ label: "google-data", until: read + 1, note: "[deleted]" }]);
  expect((await dueIn(file, rule, [], undefined))?.replaced).toBe(1);
});
