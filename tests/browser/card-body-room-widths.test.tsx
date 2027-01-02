import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { FIELD_KEEPS } from "../../src/renderer/src/cards/footerLift";
import { footer, frames, openIssueCard } from "./cardBodyRoom";
import { stageAtRest } from "./stack";

/**
 * Issue #627's card as its window narrows (INF-9659's plan, part 4): the
 * count and Decline stand beside the field only where it keeps its room.
 */
test("across window widths the footer settles in one place and keeps the field its room", async () => {
  const { bridge } = await openIssueCard();

  // Section: across window widths the footer settles in one place and stays there a frame later;
  // the narrowest keep the field its room, so their buttons wrap as before. Beside the field the
  // count and Decline leave the choices with Chat one row whenever those fit it; where they do
  // not, the choices wrap onto another row rather than breaking their labels (INF-14504).
  const places = new Set<boolean>();
  for (let width = 480; width <= 1240; width += 40) {
    await page.viewport(width, 800);
    await stageAtRest();
    await frames(4);
    const settled = footer();
    await frames(4);
    expect(footer(), `${width} wide`).toEqual(settled);
    places.add(settled.lifted);
    if (settled.lifted) {
      if (settled.fits) expect(settled.rows, `${width} wide`).toBe(1);
      expect(settled.field, `${width} wide`).toBeGreaterThanOrEqual(FIELD_KEEPS);
    }
  }
  expect([...places].sort()).toEqual([false, true]);
  expect([...new Set(bridge.unanswered)]).toEqual([]);
});
