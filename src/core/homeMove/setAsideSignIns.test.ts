import { lstatSync, mkdirSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import {
  ANTIGRAVITY_TOKEN_FILE_NAME,
  ANTIGRAVITY_UNIFIED_TOKEN_FILE_NAME,
  applyAntigravityLink,
} from "../antigravity/antigravityFolder";
import { antigravityCrewHome, removeCrewSignIns } from "../antigravity/antigravityHomes";
import { openInMemoryDatabase } from "../storage/db";
import { seedTask } from "../tasks/seedTask";
import { TaskService } from "../tasks/taskService";
import { removeSetAsideSignIns } from "./setAsideTasks";

/**
 * Removing Antigravity sign-ins takes only a link the app made, in a closed
 * task's folder. Every content here is invented.
 */

const ACCOUNT = "made-up account sign-in";
const OWN = "made-up file the app did not make";

/** The account's own token file, outside every task's folder. */
function account(root: string): string {
  const file = join(root, "account", "antigravity-cli", ANTIGRAVITY_TOKEN_FILE_NAME);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, ACCOUNT);
  return file;
}

/** A record folder holding the app's link to the account and a plain file of a token's name. */
async function record(dir: string, token: string, platform: "linux" | "win32" = "linux") {
  const program = join(await antigravityCrewHome(dir), "antigravity-cli");
  const link = join(program, ANTIGRAVITY_TOKEN_FILE_NAME);
  const own = join(program, ANTIGRAVITY_UNIFIED_TOKEN_FILE_NAME);
  applyAntigravityLink({ from: link, to: token }, platform);
  writeFileSync(own, OWN);
  return { link, own };
}

describe("Antigravity sign-ins in set-aside task folders", () => {
  it("removes a closed task's app-made link and nothing else", async () => {
    const root = scratchDir("miko-crew-set-aside-sign-ins-");
    const homeData = join(root, "userData");
    const token = account(root);
    const tasks = new TaskService({ db: openInMemoryDatabase(), strict: true });
    seedTask(tasks, { id: "closed", title: "closed", status: "cancelled" });
    seedTask(tasks, { id: "running", title: "running", status: "running" });
    seedTask(tasks, { id: "idle", title: "idle", status: "idle" });
    const at = (id: string) =>
      record(join(homeData, "moved-away", "move-1", "crewmates", id, "sessions"), token);
    const closed = await at("closed");
    const kept = [await at("running"), await at("idle"), await at("unknown-to-this-record")];

    await removeSetAsideSignIns(homeData, (id) => {
      const task = tasks.get(id);
      return task !== undefined && TaskService.isClosed(task);
    });

    expect(() => lstatSync(closed.link)).toThrow("ENOENT");
    expect(readFileSync(closed.own, "utf8")).toBe(OWN);
    for (const { link, own } of kept) {
      expect(readlinkSync(link)).toBe(token);
      expect(readFileSync(own, "utf8")).toBe(OWN);
    }
    expect(readFileSync(token, "utf8")).toBe(ACCOUNT);
  });

  it.each(["linux", "win32"] as const)(
    "tells the link the app made on %s from a plain file",
    async (platform) => {
      const root = scratchDir("miko-crew-sign-in-links-");
      const token = account(root);
      const dir = join(root, "record");
      const { link, own } = await record(dir, token, platform);

      expect(await removeCrewSignIns(dir, platform)).toEqual([
        `antigravity/antigravity-cli/${ANTIGRAVITY_TOKEN_FILE_NAME}`,
      ]);

      expect(() => lstatSync(link)).toThrow("ENOENT");
      expect(readFileSync(own, "utf8")).toBe(OWN);
      expect(readFileSync(token, "utf8")).toBe(ACCOUNT);
    },
  );
});
