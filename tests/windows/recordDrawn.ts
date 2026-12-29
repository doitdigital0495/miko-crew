import { expect, type Page } from "@playwright/test";
import { hideRecord, openRecord, recordDrawings, recordFrame, showRecordTab } from "../e2e/rails";

/** The task's record draws a row on its Activity tab, and is put away again. */
export async function expectRecordDrawn(page: Page, key: string, id: string): Promise<void> {
  // SCR-639: a Windows checkout's CRLF left the record's script refused and its
  // Activity tab blank, so only a row the installed app drew shows it ran.
  // Before the cancel, which drops the task and its row with it.
  await openRecord(page, key, id);
  await showRecordTab(page, "activity");
  await expect(
    recordFrame(page).locator("[data-record-timeline] [data-record-event]").first(),
  ).toBeVisible();
  // An open record would take the message box's next words.
  await hideRecord(page).click();
  await expect(recordDrawings(page, id)).toHaveCount(0);
}
