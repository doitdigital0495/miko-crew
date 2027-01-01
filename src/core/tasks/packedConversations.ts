import { type Dirent, type Stats, statSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as rest } from "node:timers/promises";
import type { Ticker } from "../orchestrator/ticker";
import { type AppPaths, crewmateSessionsDir } from "../paths";
import { packConversation } from "../storage/packedSession";
import { SIDECAR_SUFFIX } from "../storage/sessionReader";
import { ConversationLimit, type ConversationLimitOptions } from "./conversationLimit";
import { TaskService } from "./taskService";

/**
 * Packs the saved conversations of closed tasks, on the home and on each
 * computer that runs work (docs/task-retention.md, "A closed task's
 * conversations"): nothing is deleted, every reader opens them as before, and
 * a session that opens on a task has them unpacked first (`CrewSessions`,
 * `SessionHostOpen`).
 */

/** Long enough after a close that its last turn's records have landed. */
export const PACK_AFTER_MS = 60 * 60 * 1000;
const PASS_MS = 60 * 60 * 1000;
/** A file can come to a task closed long ago, such as its computer's copy at a later contact. */
const EVERY_TASK_MS = 24 * 60 * 60 * 1000;
/** A smaller file frees next to nothing, and reading it packed costs an open more. */
export const PACK_FROM_BYTES = 64 * 1024;
const REST_MAX_MS = 5_000;

/** The closed tasks whose conversations a computer keeps. */
export type ClosedTasks = {
  /** Those closed after `after`, or ever with none, up to `upTo`. */
  between(after: number | null, upTo: number): string[];
  /** When a task closed; null while it is open, or gone. */
  closedAt(taskId: string): number | null;
};

export type PackedConversationsOptions = {
  closed: ClosedTasks;
  sessionsDir: (taskId: string) => string;
  /** A session still holds the task's conversation, or a move carries it. */
  held: (taskId: string) => boolean;
  now: () => number;
  /** Lines in this computer's own log: what a pass did, and what it could not. */
  log: (line: string) => void;
  warn: (line: string) => void;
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
    const ids = new Set([...this.options.closed.between(this.closedUpTo, upTo), ...this.retry]);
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
    const closedAt = this.options.closed.closedAt(id);
    return closedAt !== null && this.options.now() - closedAt >= PACK_AFTER_MS;
  }

  /**
   * False when a conversation of the task is still to be packed. The folder is
   * looked at before the task's row: the first pass meets every closed task, and
   * a row read for each would hold the main thread while the app starts.
   */
  private async pack(id: string, done: PackPass): Promise<boolean> {
    const may = () => !this.stopped && this.closedLongEnough(id) && !this.options.held(id);
    let whole = true;
    for (const file of await conversationsIn(this.options.sessionsDir(id))) {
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
        // i18n-exempt: a line in the computer's own log, read in English like its others
        this.options.warn(`a conversation of closed task ${id} stays unpacked: ${String(caught)}`);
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

/** The home's closed tasks, as its record holds them. */
export function homeClosedTasks(
  tasks: Pick<TaskService, "listClosedRetentionFields" | "retentionFields">,
): ClosedTasks {
  return {
    between: (after, upTo) => tasks.listClosedRetentionFields(after, upTo).map(({ id }) => id),
    closedAt: (id) => {
      const [record] = tasks.retentionFields([id]);
      return record && TaskService.isClosed(record) ? record.closedAt : null;
    },
  };
}

/** Home wiring. */
export function startPackedConversations({
  paths,
  tasks,
  supervisor,
  ticker,
  over,
  slimmed,
  limitBytes,
}: {
  paths: Pick<AppPaths, "crewmatesDir">;
  tasks: Parameters<typeof homeClosedTasks>[0] & Pick<TaskService, "heldByLiveWork">;
  supervisor: { sessions: { conversationHeld(taskId: string): boolean } };
  ticker: Pick<Ticker, "now" | "register">;
} & Pick<ConversationLimitOptions, "over" | "slimmed" | "limitBytes">): () => Promise<void> {
  const closed = homeClosedTasks(tasks);
  const sessionsDir = (taskId: string) => crewmateSessionsDir(paths, taskId);
  const held = (taskId: string) => supervisor.sessions.conversationHeld(taskId);
  const log = (line: string) => console.info(`[tasks] ${line}`);
  const warn = (line: string) => console.warn(`[tasks] ${line}`);
  const limit = new ConversationLimit({
    closed: () =>
      tasks
        .listClosedRetentionFields(null, ticker.now() - PACK_AFTER_MS)
        .flatMap(({ id, closedAt }) => (closedAt === null ? [] : [{ id, closedAt }])),
    builtOn: () => tasks.heldByLiveWork(),
    sessionsDir,
    resting: (taskId) => closed.closedAt(taskId) !== null && !held(taskId),
    over,
    slimmed,
    limitBytes,
    log,
    warn,
  });
  const stopPacking = startPacking({
    closed,
    sessionsDir,
    held,
    ticker,
    log,
    warn,
    // After the pack, as the limit is on what the conversations take packed.
    packed: () => limit.pass(),
  });
  return async () => {
    limit.stop();
    await stopPacking();
  };
}

/** A pass at the start and each hour. Answers its stop, for a first mate or work that leaves this computer. */
export function startPacking({
  ticker,
  packed: after,
  ...options
}: Omit<PackedConversationsOptions, "now"> & {
  ticker: Pick<Ticker, "now" | "register">;
  /** What runs after each pass; one still running answers for the next too. */
  packed?: () => Promise<void>;
}): () => Promise<void> {
  const conversations = new PackedConversations({ ...options, now: ticker.now });
  let running: Promise<void> | undefined;
  const pass = () =>
    conversations.sweep().then(
      ({ packed, before, after, failed }) => {
        if (packed + failed > 0)
          options.log(
            // i18n-exempt: a line in the computer's own log, read in English like its others
            `packed ${packed} conversations of closed tasks (${before} bytes to ${after}), left ${failed} as they were`,
          );
      },
      // i18n-exempt: a line in the computer's own log, read in English like its others
      (error) => options.warn(`the pass over closed tasks' conversations failed: ${String(error)}`),
    );
  const sweep = () => {
    running ??= pass()
      .then(() => after?.())
      // i18n-exempt: a line in the computer's own log, read in English like its others
      .catch((error) => options.warn(`the limit on conversations failed: ${String(error)}`))
      .finally(() => {
        running = undefined;
      });
    return running;
  };
  void sweep();
  ticker.register("packed-conversations", PASS_MS, sweep);
  return async () => {
    await conversations.stop();
    await running;
  };
}
