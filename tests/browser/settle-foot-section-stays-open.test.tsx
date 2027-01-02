import { changeLinesShortWords } from "@shared/vocabulary";
import { expect, test } from "vitest";
import {
  LINES,
  reasonsDrawn,
  refreshedWhileRead,
  SENT_BACK,
  SENT_BACK_ONCE,
} from "./sentBackReasons";

/**
 * A section a person opened in a merge card's fact strip stays open when the
 * app refreshes the strip (INF-20438). The host rewrites the strip while the
 * card is up, and the frame takes the new facts in the document it has. On a
 * merge card whose change was sent back from its batch, that refresh closed
 * the reason while it was being read, and own-batches.spec.ts failed when one
 * landed between two of its reads. The failed checks' rows, the strip's other
 * sections, are held through a refresh by check-verdict.spec.ts, and another
 * send-back joining the reason by settle-foot-section-takes-more.test.tsx.
 */

test("a merge card's send-back reasons stay open when the change's lines join the strip", async () => {
  await refreshedWhileRead(
    SENT_BACK_ONCE,
    { ...SENT_BACK_ONCE, lines: LINES },
    changeLinesShortWords(LINES.added, LINES.deleted),
  );
  expect(await reasonsDrawn()).toEqual([expect.stringContaining(SENT_BACK.reason)]);
});
