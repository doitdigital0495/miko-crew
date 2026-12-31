import { type Dirent, type Stats, statSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as rest } from "node:timers/promises";
import type { Ticker } from "../orchestrator/ticker";
import { type AppPaths, crewmateSessionsDir } from "../paths";
import { packConversation } from "../storage/packedSession";
import { SIDECAR_SUFFIX } from "../storage/sessionReader";
import { TaskService } from "./taskService";

/**
 * Packs the saved conversations of closed tasks on the home
 * (docs/task-retention.md, "A closed task's conversations"): nothing is
 * deleted, every reader opens them as before, and a session that opens on a
 * task has them unpacked first (`CrewSessions`).
 */

/** Long enough after a close that its last turn's records have landed. */
export const PACK_AFTER_MS = 60 * 60 * 1000;
const PASS_MS = 60 * 60 * 1000;
/** A file can come to a task closed long ago, such as its computer's copy at a later contact. */
const EVERY_TASK_MS = 24 * 60 * 60 * 1000;
/** A smaller file frees next to nothing, and reading it packed costs an open more. */
export const PACK_FROM_BYTES = 64 * 1024;
const REST_MAX_MS = 5_000;

export type PackedConversationsOptions = {
  paths: Pick<AppPaths, "crewmatesDir">;
  tasks: Pick<TaskService, "listClosedRetentionFields" | "retentionFields">;
  /** A session still holds the task's conversation, or a move carries it. */
  held: (taskId: string) => boolean;
  now: () => number;
};

export type PackPass = { packed: number; before: number; after: number; failed: number };

export class PackedConversations {
  private running: Promise<PackPass> | undefined;
  private stopped = false;
  private everyTaskAt = Number.NEGATIVE_INFINITY;
  private closedUpTo: number | null = null;
  /** Closed tasks a pass could not finish, looked at again by the next. */
  private retry = new Set<string>();

  constructor(private readonly options: PackedConversationsOptions) {}

  /** One pass; one already running answers for both. */
  sweep(): Promise<PackPass> {
    this.running ??= this.pass().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  /** Ends the pass at once with every conversation whole; settles when it writes nothing more. */
  async stop(): Promise<void> {
    this.stopped = true;
    await this.running?.catch(() => undefined);
  }

  private async pass(): Promise<PackPass> {
    const done: PackPass = { packed: 0, before: 0, after: 0, failed: 0 };
    if (this.stopped) return done;
    const now = this.options.now();
    if (now - this.everyTaskAt >= EVERY_TASK_MS) this.closedUpTo = null;
    const upTo = now - PACK_AFTER_MS;
    const closed = this.options.tasks.listClosedRetentionFields(this.closedUpTo, upTo);
    const ids = new Set([...closed.map(({ id }) => id), ...this.retry]);
    if (this.closedUpTo === null) this.everyTaskAt = now;
    this.closedUpTo = upTo;
    this.retry = new Set();
    for (const id of ids) {
      if (this.stopped) break;
      if (!(await this.pack(id, done))) this.retry.add(id);
    }
    return done;
  }

  /** Read at each step, as a task can be opened again while its files are packed. */
  private closedLongEnough(id: string): boolean {
    const [record] = this.options.tasks.retentionFields([id]);
    return (
      record !== undefined &&
      TaskService.isClosed(record) &&
      record.closedAt !== null &&
      this.options.now() - record.closedAt >= PACK_AFTER_MS
    );
  }

  /**
   * False when a conversation of the task is still to be packed. The folder is
   * looked at before the task's row: the first pass meets every closed task, and
   * a row read for each would hold the main thread while the app starts.
   */
  private async pack(id: string, done: PackPass): Promise<boolean> {
    const may = () => !this.stopped && this.closedLongEnough(id) && !this.options.held(id);
    let whole = true;
    for (const file of await conversationsIn(crewmateSessionsDir(this.options.paths, id))) {
      // Opened again: its next close brings it to a pass anew.
      if (!this.closedLongEnough(id)) return true;
      if (!may()) return false;
      const started = performance.now();
      try {
        const packed = await packConversation(file, may);
        if (packed) {
          done.packed += 1;
          done.before += packed.before;
          done.after += packed.after;
        } else whole = false;
      } catch (caught) {
        whole = false;
        done.failed += 1;
        console.warn(`[tasks] a conversation of closed task ${id} stays unpacked:`, caught);
      }
      // At most half of the time, so the first pass over years of tasks leaves the disk to the crew.
      if (!this.stopped)
        await rest(Math.min(performance.now() - started, REST_MAX_MS), undefined, { ref: false });
    }
    return whole;
  }
}

/** The plain conversations in a record folder worth packing, a session's served sidecar left out. */
async function conversationsIn(dir: string): Promise<string[]> {
  let entries: Dirent[];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  return entries
    .filter(
      (entry) =>
        entry.isFile() && entry.name.endsWith(".jsonl") && !entry.name.endsWith(SIDECAR_SUFFIX),
    )
    .map((entry) => join(dir, entry.name))
    .filter((file) => sizeOf(file) >= PACK_FROM_BYTES);
}

function sizeOf(file: string): number {
  const facts: Stats | undefined = statSync(file, { throwIfNoEntry: false });
  return facts?.size ?? 0;
}

/** Home wiring: a pass at the start and each hour. Answers its stop, for a first mate that leaves this computer. */
export function startPackedConversations({
  paths,
  tasks,
  supervisor,
  ticker,
}: Pick<PackedConversationsOptions, "paths" | "tasks"> & {
  supervisor: { sessions: { conversationHeld(taskId: string): boolean } };
  ticker: Pick<Ticker, "now" | "register">;
}): () => Promise<void> {
  const conversations = new PackedConversations({
    paths,
    tasks,
    held: (taskId) => supervisor.sessions.conversationHeld(taskId),
    now: ticker.now,
  });
  const sweep = () =>
    conversations.sweep().then(
      ({ packed, before, after, failed }) => {
        if (packed + failed > 0)
          console.info(
            `[tasks] packed ${packed} conversations of closed tasks (${before} bytes to ${after}), left ${failed} as they were`,
          );
      },
      // i18n-exempt: a line in the app's own log, read in English like its others
      (error) => console.warn("[tasks] the pass over closed tasks' conversations failed:", error),
    );
  void sweep();
  ticker.register("packed-conversations", PASS_MS, sweep);
  return () => conversations.stop();
}
