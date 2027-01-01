import type { Dirent } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as rest } from "node:timers/promises";
import { conversationNameOf, isConversation, isPacked } from "../storage/packedSession";
import { SIDECAR_SUFFIX } from "../storage/sessionReader";
import { slimConversation } from "../storage/slimConversation";
import { readSlimmed, writeSlimmed } from "../storage/slimmedMarker";

/**
 * The limit on the packed conversations of closed tasks (docs/task-retention.md,
 * "The limit on packed conversations"): past it the oldest closed tasks lose
 * their tool output and pictures until the rest fit. No conversation is ever
 * removed.
 */
export const CONVERSATIONS_LIMIT_BYTES = 60 * 1024 ** 3;
const REST_MAX_MS = 5_000;

/** The conversations in a record folder, each with its size on disk. */
async function conversationsIn(dir: string): Promise<{ name: string; bytes: number }[]> {
  let entries: Dirent[];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const found = entries.filter(
    (entry) =>
      entry.isFile() &&
      isConversation(entry.name) &&
      !conversationNameOf(entry.name).endsWith(SIDECAR_SUFFIX),
  );
  return Promise.all(
    found.map(async ({ name }) => ({ name, bytes: (await stat(join(dir, name))).size })),
  );
}

export type SlimmedTask = { saved: number; failed: number };

/**
 * Slims each packed conversation of one closed task that does not stand
 * slimmed already. A plain one waits for the packing pass.
 */
export async function slimTask(
  dir: string,
  may: () => boolean,
  warn: (line: string) => void,
): Promise<SlimmedTask> {
  const done: SlimmedTask = { saved: 0, failed: 0 };
  const slimmed = (await readSlimmed(dir)) ?? { files: {} };
  for (const { name, bytes } of await conversationsIn(dir)) {
    const own = conversationNameOf(name);
    const before = slimmed.files[own];
    if (!isPacked(name) || before === bytes || !may()) continue;
    // Said before the file changes, so a stop between the two is still known.
    slimmed.files[own] = 0;
    await writeSlimmed(dir, slimmed);
    const started = performance.now();
    let left = before;
    try {
      const result = await slimConversation(join(dir, own), may);
      if (!result) done.failed += 1;
      else if (result.after < result.before) {
        done.saved += result.before - result.after;
        left = result.after;
      }
    } catch (caught) {
      done.failed += 1;
      // i18n-exempt: a line in the computer's own log, read in English like its others
      warn(`a conversation in ${dir} stays as it is: ${String(caught)}`);
    }
    if (left === undefined) delete slimmed.files[own];
    else slimmed.files[own] = left;
    await writeSlimmed(dir, slimmed);
    // At most half of the time, as packing takes.
    await rest(Math.min(performance.now() - started, REST_MAX_MS), undefined, { ref: false });
  }
  return done;
}

export type ConversationLimitOptions = {
  /** Every task closed long enough to be packed. */
  closed: () => { id: string; closedAt: number }[];
  /** The tasks open work builds on, the open ones included. */
  builtOn: () => ReadonlySet<string>;
  sessionsDir: (taskId: string) => string;
  /** Closed, and no session holds it and no move carries it. */
  resting: (taskId: string) => boolean;
  /** Slimming left the conversations over the limit, at this many bytes. */
  over: (bytes: number) => void;
  /** The closed tasks slimmed here, for the computers that ran them to slim their copies. */
  slimmed: (taskIds: string[]) => Promise<void>;
  log: (line: string) => void;
  warn: (line: string) => void;
  limitBytes?: number;
};

export class ConversationLimit {
  private stopped = false;

  constructor(private readonly options: ConversationLimitOptions) {}

  stop(): void {
    this.stopped = true;
  }

  async pass(): Promise<void> {
    const limit = this.options.limitBytes ?? CONVERSATIONS_LIMIT_BYTES;
    const builtOn = this.options.builtOn();
    const tasks: { id: string; closedAt: number; slimmed: boolean }[] = [];
    let total = 0;
    for (const { id, closedAt } of this.options.closed()) {
      if (this.stopped) return;
      const dir = this.options.sessionsDir(id);
      const files = await conversationsIn(dir);
      if (files.length === 0) continue;
      total += files.reduce((sum, { bytes }) => sum + bytes, 0);
      const named = (await readSlimmed(dir))?.files ?? {};
      tasks.push({ id, closedAt, slimmed: Object.keys(named).length > 0 });
    }
    tasks.sort((a, b) => a.closedAt - b.closedAt);
    let saved = 0;
    for (const task of tasks) {
      if (total <= limit || this.stopped) break;
      if (builtOn.has(task.id)) continue;
      const may = () => !this.stopped && this.options.resting(task.id);
      const done = await slimTask(this.options.sessionsDir(task.id), may, this.options.warn);
      total -= done.saved;
      saved += done.saved;
      task.slimmed ||= done.saved > 0;
    }
    if (this.stopped) return;
    if (saved > 0)
      // i18n-exempt: a line in the computer's own log, read in English like its others
      this.options.log(`slimmed closed tasks' conversations by ${saved} bytes, ${total} now`);
    if (total > limit) this.options.over(total);
    const there = tasks.filter((task) => task.slimmed && !builtOn.has(task.id)).map(({ id }) => id);
    if (there.length > 0) await this.options.slimmed(there);
  }
}
