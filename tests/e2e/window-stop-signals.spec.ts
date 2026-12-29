import { existsSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { RUN_NOTE_FILE } from "../../src/core/runNote";
import { launchApp } from "./launch";

/**
 * A stop signal to the app opened with its window: what a Linux restart or
 * sign-out sends it. Source: the bug that a signal ended the process before
 * its core stopped, so the next start counted an unexpected stop, and two in
 * a row held the tasks at work (docs/inbox.md, "A turn the app stops under
 * twice"). Data: a throwaway data folder and HOME (`launchApp`). Completion:
 * the process's own end.
 */
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  test(`${signal} stops the app and its window cleanly`, async () => {
    const opened = await launchApp();
    try {
      const child = opened.app.process();
      const note = join(opened.userDataDir, RUN_NOTE_FILE);
      // The core runs, its sign-in store and that store's own signal listener loaded with it.
      expect(existsSync(note)).toBe(true);
      const ended = new Promise((resolve) =>
        child.once("exit", (code, by) => resolve({ code, by })),
      );
      child.kill(signal);
      expect(await ended).toEqual({ code: 0, by: null });
      expect(existsSync(note)).toBe(false);
      // SQLite removes these as the last connection closes, so the saved data was closed in order.
      for (const left of ["firstmate.db-wal", "firstmate.db-shm"])
        expect(existsSync(join(opened.userDataDir, left)), left).toBe(false);
    } finally {
      await opened.close();
    }
  });
}
