import { expect, test } from "vitest";
import {
  LINES,
  reasonsDrawn,
  refreshedWhileRead,
  SENT_BACK,
  SENT_BACK_AGAIN,
  SENT_BACK_ONCE,
} from "./sentBackReasons";

/**
 * The section settle-foot-section-stays-open.test.tsx holds open (INF-20438)
 * also takes what a refresh adds to it: another send-back joins the reason
 * being read. A file of its own, since a window opens once per file and each
 * home is a core's boot.
 */
test("another send-back joins a merge card's reasons while they are read", async () => {
  await refreshedWhileRead(
    { ...SENT_BACK_ONCE, lines: LINES },
    { ...SENT_BACK_ONCE, lines: LINES, sentBack: [SENT_BACK, SENT_BACK_AGAIN] },
    SENT_BACK_AGAIN.reason,
  );
  expect(await reasonsDrawn()).toEqual([
    expect.stringContaining(SENT_BACK.reason),
    expect.stringContaining(SENT_BACK_AGAIN.reason),
  ]);
});
