import { existsSync, readdirSync } from "node:fs";
import { basename, join, sep } from "node:path";
import type { AwayCopy, ComputerMove } from "@shared/placement";
import { RUNS_ON_THIS_MAC } from "@shared/repos";
import {
  EARLIER_DELETED_NOTES,
  type KeptOutsideData,
  type OutsideDataDeleted,
  outsideDataDeletedNote,
} from "@shared/savedOutsideData";
import { removeStore } from "../antigravity/antigravityHomes";
import type { RunningOutput } from "../jobs/jobManager";
import { takeOwnTurn } from "../ownTurns";
import { type AppPaths, crewmateSessionsDir, crewmateTempDir } from "../paths";
import type { LegacyCalls } from "../storage/outsideDataScrub";
import type { TaskRecord } from "../storage/taskRecords";
import { WIDER_OUTSIDE_DELETION } from "../storage/widerOutsideDeletion";
import { HANDOVER_IN_DIR_NAME } from "../tasks/handoverFiles";
import { KeptOutsideThere, type KeptOutsideThereOptions } from "./keptOutsideThere";
import { placeFiles } from "./livePlaces";
import {
  ClaudeFiles,
  ClearedFiles,
  conversationFiles,
  conversationTexts,
  type DueKind,
  dueAmong,
  dueInRunning,
  dueRule,
  mayHold,
  removeNamedFiles,
  removeSavedFiles,
  sessionIdsIn,
  storeDue,
  writeDue,
} from "./outsideDataFiles";
import type { OutsidePlace, OutsidePlaces } from "./outsidePlaces";
import { FIRSTMATE_READER, type OutsideFile, type OutsideReads } from "./outsideReads";
import { keptOutputs, keptTaskFolders, savedOutputs } from "./taskWordFiles";

/**
 * Words from outside, kept no longer than their kind declares (INF-952,
 * INF-1094; docs/task-retention.md, "Words from outside"), in every place
 * the crew uses now that keeps them (`LIVE_PLACES`).
 *
 * The integrations fence what an agent reads from a kind that declares it
 * (`@shared/outsideData`) and note which conversation received it, and when
 * (`OutsideReads`). This pass puts a short note where those words were, in
 * the files that conversation is saved in - the session the app keeps, its
 * copy of a Claude session, and the Claude client's own transcript with the
 * outputs it saved beside it - in the outputs saved apart from it
 * (`taskWordFiles.ts`), and in each place no conversation keeps, which has a
 * pass of its own (`places`).
 * The Antigravity program's own store of a conversation goes whole instead,
 * and that conversation starts over at its next turn (`storeDue`).
 * Every other file and every other line stays; the captain's D2 keeps sessions,
 * and their answer on INF-952 chose replacing a passage over removing one.
 * A crewmate's conversation on a computer that runs work is replaced there,
 * through that computer, with this Mac's copy of its record (`placed`), and
 * a due file in the copy a task left on a computer it moved off is removed
 * there too (`left`).
 *
 * `sweep` replaces what is past its kind's days, reading only the
 * conversations the ledger names; `deleteNow` replaces everything read so
 * far in every conversation, words read before the fence existed included
 * (`LegacyCalls`). A conversation in a turn is never rewritten under its
 * writer: it is let go of first, between turns, and one still working, or
 * on a computer out of reach or not updated yet, is read again on a later
 * sweep.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whether a computer move still holds another copy of the task's hand-over
 * folder that this pass cannot clear:
 * - `moving`: work is crossing while the record still names `from`.
 * - `retiring`: a remote `from` still on the computer list keeps its folder
 *   until `retireMoved` removes it (`away` and `joined` leave no copy for the
 *   move to retire; `this-mac` goes in this pass).
 * - `undoing`: a failed move may have unpacked files on a remote `to` still on
 *   the computer list until `undoMovedDestination` removes it.
 */
function moveHoldsAnotherCopy(
  move: ComputerMove | undefined,
  computers?: readonly string[],
): boolean {
  if (!move) return false;
  if (move.phase === "moving") return true;
  if (move.phase === "retiring")
    return (
      move.from !== RUNS_ON_THIS_MAC &&
      !move.away &&
      !move.joined &&
      (!computers || computers.includes(move.from))
    );
  if (move.phase === "undoing")
    return move.to !== RUNS_ON_THIS_MAC && (!computers || computers.includes(move.to));
  return false;
}

/**
 * The files whose last save by `before` is due: saving a file again replaced
 * the copy in the folder, which goes by that later save's own time.
 */
function dueNames(
  saves: readonly OutsideFile[],
  due: readonly OutsideFile[],
  before = Number.POSITIVE_INFINITY,
): string[] {
  const last = new Map<string, OutsideFile>();
  for (const save of saves)
    if (save.at <= before && save.at >= (last.get(save.file)?.at ?? Number.NEGATIVE_INFINITY))
      last.set(save.file, save);
  return [...last.values()].filter((save) => due.includes(save)).map((save) => save.file);
}

/**
 * The due files to remove from the first mate's own copy of the folder. A task
 * on another computer saves there, so what stands here is an original from
 * before its move, which no later save replaced.
 */
function dueInHomeFolder(
  record: TaskRecord,
  dueSaves: readonly OutsideFile[],
  dueListed: readonly string[],
): readonly string[] {
  if (record.deviceId) return [...new Set(dueSaves.map((entry) => entry.file))];
  return dueListed;
}

function leftKey(copy: AwayCopy, file: string): string {
  return `${copy.from}:${copy.at}:${file}`;
}

function hasMovePack(moveDir: string): boolean {
  if (!existsSync(moveDir)) return false;
  try {
    return readdirSync(moveDir).some((name) => name.endsWith(".pack"));
  } catch {
    return false;
  }
}

/**
 * What one placed task's visit came to (`SavedOutsideDataOptions.placed`):
 * its conversation there and this Mac's copy changed or held nothing due,
 * it is working (`waiting`, which that computer answers after it removed the
 * files named), this Mac could not ask that computer yet (`unasked`, so
 * those files are still there), its computer is no longer on the list
 * (`gone`, so this Mac's copy is all there is), or it follows once its
 * computer is back in reach or updated. With `stays`, those of the named
 * files are still in its hand-over folder there. With `storeWent`, the
 * Antigravity program's own store that held what it read until now is gone
 * there, even when the rest of the visit is still to finish.
 */
export type PlacedOutsideVisit =
  | "changed"
  | "unchanged"
  | "waiting"
  | "unasked"
  | "gone"
  | OutsideLater
  | {
      visit: "changed" | "unchanged" | "waiting";
      stays: readonly string[];
      storeWent?: boolean;
    };

/** A conversation or folder that follows once its computer is back in reach, or updated. */
export type OutsideLater = { computer: string; until: "reach" | "update" };

/** What is due in one pass, as data a computer that runs work can be sent. */
export type OutsideDue = { kinds: readonly DueKind[]; legacy: readonly LegacyCalls[] };

export type SavedOutsideDataOptions = {
  paths: AppPaths;
  reads: OutsideReads;
  task: (taskId: string) => TaskRecord | undefined;
  tasks: () => readonly TaskRecord[];
  /** The open tasks by id alone: a pass no click asked for reads no long record whole in one turn. */
  openTasks: () => readonly string[];
  /** Each fenced kind and how long its words stay (`IntegrationBinding.kept`). */
  kept: () => readonly KeptOutsideData[];
  /** The names an unfenced call reached each kind by. */
  legacy: () => readonly LegacyCalls[];
  /** Every folder the Claude client keeps transcripts in: `~/.claude` and each Claude account's own. */
  claudeConfigDirs: () => readonly string[];
  /** The first mate's Claude session ids, the current one before its first copy included. */
  firstmateClaudeSessions: () => readonly string[];
  /** The first mate's Pi session file, which its seat resumes on a Pi model; absent when none. */
  firstmateSessionFile?: () => string | undefined;
  /** The live conversations' owners: the supervisor's crewmates and the first mate. */
  conversations: {
    /** In a turn, or opening: its files are left for a later sweep, unread. */
    busy: (reader: string) => boolean;
    /** Let go of it between turns, so its next turn opens it from its files; false when it could not. */
    release: (reader: string) => Promise<boolean>;
    /** A live conversation holds its files now. */
    held: (reader: string) => boolean;
  };
  /**
   * A task whose conversation a computer that runs work holds: what is due
   * goes there, by that computer, and from this Mac's copy of its record
   * (`PlacedSessions.deleteOutside`), with the files from outside due in
   * its hand-over folder there, by kept name. Any answer but `gone`,
   * `unasked` or a later one means that computer removed them, less those in
   * its `stays`. With `filesOnly`, none of the conversation's words is due.
   * `store` says the ledger names words due in the Antigravity program's own
   * store there.
   */
  placed: (
    record: TaskRecord,
    due: OutsideDue & { store: boolean },
    files: readonly string[],
    filesOnly: boolean,
  ) => Promise<PlacedOutsideVisit>;
  /**
   * The files from outside due in the folder a task left on a computer it
   * moved off while that computer was out of reach
   * (`PlacedSessions.deleteLeftOutside`), by kept name: undefined once that
   * computer removed them. It never throws, so what one left computer cannot
   * do holds back neither the task's own files nor another task's. Unused
   * with the wider deletion on.
   */
  left: (
    taskId: string,
    deviceId: string,
    due: OutsideDue,
    files: readonly string[],
  ) => Promise<OutsideLater | undefined>;
  /** Computers currently on the Devices list; a retiring, undoing or left computer removed from it holds nothing. */
  computers?: () => readonly string[];
  /**
   * The kept working files on computers their tasks' records do not name;
   * absent, no computer keeps any. Asked for only with the wider deletion on.
   */
  keptThere?: Pick<KeptOutsideThereOptions, "listed" | "clean">;
  /** The places no conversation keeps, each cleaned whatever the ledger names. */
  places: OutsidePlaces;
  /** What a conversation's commands still running here have printed; absent, none runs. */
  running?: (reader: string) => readonly RunningOutput[];
  /**
   * The computers that clean the outputs saved apart from a conversation -
   * this one's id is empty - and the tasks that may still hold some, read
   * once for each (`OutsideReads.readOutputs`). Absent, none is owed a read.
   */
  outputs?: {
    computers: () => readonly string[];
    tasks: () => readonly Pick<TaskRecord, "id" | "deviceId">[];
  };
  now: () => number;
  log: (line: string) => void;
  /** Optional hook called when outside data is deleted (label omitted for global Data delete). */
  onDelete?: (label?: string) => void;
  /** Optional hook called on each retention sweep to expire local provider caches. */
  onSweep?: () => void;
};

/** `left` marks one whose own conversation is done: only a folder it left elsewhere still waits. */
type Later = OutsideLater & { left?: true };

type Visit = "changed" | "unchanged" | "waiting" | "held" | "gone" | Later;

/** This pass is through with the conversation, though a copy of a due file elsewhere keeps its name listed. */
function holdsNameOnly(visit: Visit): boolean {
  return visit === "held" || (typeof visit === "object" && visit.left === true);
}

/** One pass, as each of its visits reads it. */
type Pass = {
  due: OutsideDue;
  /** The moment by which every kept kind's words are due. */
  cutoff: number;
  /** Every file is read, whenever it was last written. */
  full: boolean;
  /** The Claude client's files, listed once a visit first needs them. */
  claude: () => Promise<ClaudeFiles>;
  /** Each closed task's kept working files. */
  kept: ReadonlyMap<string, readonly string[]>;
};

/** Which conversation a visit is for, and what of it is due. */
type Visiting = Pass & {
  reader: string;
  /** False for one due only for a saved file, whose words are not read again for it. */
  wordsDue: boolean;
  claude: () => Promise<ClaudeFiles>;
  /** The kind whose row the captain removed, on that delete. */
  label?: string;
};

export class SavedOutsideData {
  private pass: Promise<unknown> = Promise.resolve();
  /** What a visit still to be finished need not read again, by conversation. */
  private readonly unfinished = new Map<string, ClearedFiles>();
  /** Holds whose reachable copies are already cleaned, keyed by task id (`moveHoldKey`). */
  private readonly heldMove = new Map<string, string>();
  /**
   * What each left computer already removed while another copy still keeps
   * the names listed, by task (`leftKey`), so no sweep asks it again. Lost at
   * a restart, which only asks once more.
   */
  private readonly leftDone = new Map<string, Set<string>>();

  private readonly keptThere: KeptOutsideThere | undefined;

  constructor(private readonly options: SavedOutsideDataOptions) {
    const { reads, task, log } = options;
    const keptThere = WIDER_OUTSIDE_DELETION ? options.keptThere : undefined;
    this.keptThere = keptThere && new KeptOutsideThere({ ...keptThere, reads, task, log });
  }

  /**
   * The captain's delete: everything read so far goes from every
   * conversation, now, or once a working one pauses or its computer is
   * back in reach or updated. With a kind's label, only that kind's words
   * go, as when a row of that kind is removed.
   */
  async deleteNow(label?: string): Promise<OutsideDataDeleted> {
    const { visits, places } = await this.queue(async () => {
      this.options.reads.setDeleteBefore(this.options.now(), label);
      this.options.onDelete?.(label);
      const due = this.due();
      // With the switch off, one kind's delete by name reaches that kind's rows alone and
      // leaves panels' stores to their days.
      const scoped = this.scoped(label);
      const named = due && scoped ? this.of(scoped, due) : due;
      const places =
        named &&
        this.eachPlace(async (place, id) =>
          scoped && id === "panels"
            ? new Set<string>()
            : place.delete(this.dueFor(id, named), label === undefined),
        );
      await this.oweStores();
      // The delete reads every saved output it reaches, so the next sweep owes only what it left.
      this.oweOutputs();
      const cutoff = this.cutoff();
      if (cutoff !== undefined) this.keptThere?.settleList(cutoff, true);
      const readers = [FIRSTMATE_READER, ...this.options.tasks().map((task) => task.id)];
      const visits = await this.visitAll(readers, { full: true, label });
      const kept =
        (due && cutoff !== undefined && (await this.keptThere?.visit(due, cutoff))) || [];
      return {
        visits: [
          ...visits.map((visit, index) => ({ reader: readers[index] ?? "", visit })),
          ...kept,
        ],
        places,
      };
    });
    const changed = new Set<string>();
    for (const readers of (await places) ?? []) for (const reader of readers) changed.add(reader);
    const later = new Map<string, OutsideLater & { conversations: number }>();
    for (const { reader, visit } of visits) if (visit === "changed") changed.add(reader);
    const waiting = new Set<string>();
    for (const { reader, visit } of visits) {
      // It follows, so it is not counted as deleted from yet.
      if (
        visit === "waiting" ||
        visit === "unasked" ||
        visit === "held" ||
        typeof visit === "object"
      )
        changed.delete(reader);
      if (visit === "waiting" || visit === "unasked" || visit === "held") waiting.add(reader);
      if (typeof visit !== "object" || !("until" in visit)) continue;
      const key = `${visit.until}:${visit.computer}`;
      const counted = later.get(key) ?? {
        computer: visit.computer,
        until: visit.until,
        conversations: 0,
      };
      counted.conversations += 1;
      later.set(key, counted);
    }
    return {
      conversations: changed.size,
      waiting: waiting.size,
      ...(later.size > 0 ? { elsewhere: [...later.values()] } : {}),
    };
  }

  /** The conversations whose words are now past their days, or before the captain's delete. */
  async sweep(): Promise<void> {
    this.options.onSweep?.();
    const due = this.due();
    const places = due && this.eachPlace((place, id) => place.sweep(this.dueFor(id, due)));
    await this.queue(async () => {
      const cutoff = this.cutoff();
      if (cutoff === undefined) return;
      await this.oweStores();
      this.oweOutputs();
      this.options.reads.oweWhole(this.options.now(), cutoff, () => [
        FIRSTMATE_READER,
        ...this.options.openTasks(),
      ]);
      this.keptThere?.settleList(cutoff);
      const readers = this.options.reads.due(cutoff, this.cutoffs());
      if (readers.length) await this.visitAll(readers, { full: false });
      const dueNow = this.due();
      if (dueNow) await this.keptThere?.visit(dueNow, cutoff);
    });
    await places;
  }

  /** Files of this task came to where a pass looks, after one may have settled it without them. */
  readAgain(taskId: string): void {
    this.options.reads.retry(taskId);
  }

  /** Puts in line, once for each computer, the tasks whose saved outputs no pass ever read. */
  private oweOutputs(): void {
    const { outputs, reads } = this.options;
    // Marked as read only once a pass replaces them, or none would after the switch goes on.
    if (!WIDER_OUTSIDE_DELETION) return;
    const owed = outputs?.computers().filter((computer) => !reads.outputsWereRead(computer));
    if (!outputs || !owed?.length) return;
    const tasks = outputs.tasks();
    for (const computer of owed)
      reads.readOutputs(
        computer,
        tasks.filter((task) => (task.deviceId ?? "") === computer).map((task) => task.id),
      );
  }

  /**
   * Once: an earlier version put a note where an open conversation's words
   * were and settled its hours, while the Antigravity program's store kept
   * the words. Each open task whose text holds such a note is due again,
   * wherever it runs: this computer may have no copy of its store.
   */
  private async oweStores(): Promise<void> {
    const { reads, paths } = this.options;
    if (reads.storesWereOwed()) return;
    const notes = [
      ...this.options.kept().map((kind) => outsideDataDeletedNote(kind.what)),
      ...Object.values(EARLIER_DELETED_NOTES).flatMap((earlier) => earlier ?? []),
    ];
    const owed: string[] = [];
    for (const id of this.options.openTasks()) {
      // Listing a task's files is synchronous, and a long record has hundreds of open tasks.
      await takeOwnTurn();
      for (const file of await placeFiles("task", join(paths.crewmatesDir, id), "conversation"))
        if (await mayHold(file, notes)) {
          owed.push(id);
          break;
        }
    }
    reads.oweStores(owed);
  }

  /** What each place's own pass answers; one that could not finish is said, and the others still go. */
  private async eachPlace<T>(pass: (place: OutsidePlace, id: string) => Promise<T>): Promise<T[]> {
    const answers = await Promise.all(
      Object.entries(this.options.places).map(async ([id, place]) => {
        try {
          return [await pass(place, id)];
        } catch (error) {
          this.options.log(
            `[outside-data] ${id}: ${error instanceof Error ? error.message : String(error)}`,
          );
          return [];
        }
      }),
    );
    return answers.flat(1) as T[];
  }

  /** The copied text is cleaned before it rejoins the live record, without rewriting the old copy. */
  copyReturnedRecord(
    copy: (prepare: (incoming: string) => Promise<void>) => Promise<void>,
  ): Promise<void> {
    return this.queue(() =>
      copy(async (incoming) => {
        const due = this.due();
        if (!due) return;
        const rule = { ...dueRule(due.kinds), noWriter: true };
        const files = await conversationFiles({ dir: incoming }, undefined);
        const found = await dueAmong(files, rule, due.legacy);
        const written = await writeDue(found.due, rule, due.legacy);
        if (found.unread.length || !written.finished)
          throw new Error("its live record still holds due words from outside");
      }),
    );
  }

  /** Clean the old home folder before it is reused, without dropping a newer save from a reachable worker. */
  prepareReturnedFiles<T>(taskId: string, restore: () => Promise<T>): Promise<T> {
    return this.queue(() =>
      prepareReturnedHandover(
        this.options.reads,
        taskId,
        this.handedOverTo(taskId),
        restore,
        () => {
          const cutoff = this.cutoff();
          return cutoff === undefined
            ? []
            : this.options.reads.dueFiles(taskId, cutoff, this.cutoffs());
        },
      ),
    );
  }

  /** One pass at a time: a delete waits for a sweep under way, and the other way round. */
  private queue<T>(run: () => Promise<T>): Promise<T> {
    const next = this.pass.then(run, run);
    this.pass = next.catch(() => {});
    return next;
  }

  /** The moment before which every kept kind's words are due; the longest-kept kind decides. */
  private cutoff(): number | undefined {
    const cutoffs = [...this.cutoffs().values()];
    return cutoffs.length ? Math.min(...cutoffs) : undefined;
  }

  private cutoffs(): Map<string, number> {
    const now = this.options.now();
    return new Map(
      this.options
        .kept()
        .map((kind) => [
          kind.label,
          Math.max(
            now - kind.days * DAY_MS,
            this.options.reads.deleteBefore(kind.label) ?? Number.NEGATIVE_INFINITY,
          ),
        ]),
    );
  }

  /**
   * Has each computer the task left a copy on, moving off it while it was out
   * of reach, remove the due files saved before that move
   * (`WorkShape.away_copies`; docs/helper.md, "Moving a task off a computer
   * that is out of reach"). Answers a computer that still has to, if one
   * does; one no longer on the list, or whose copy went, holds nothing.
   */
  private async clearLeft(
    record: TaskRecord,
    { due, cutoff, label }: Visiting,
  ): Promise<Later | undefined> {
    const saves = this.options.reads.filesOf(record.id);
    const dueEntries = this.dueSavesOf(saves, cutoff, label);
    const done = this.leftDone.get(record.id) ?? new Set<string>();
    const computers = this.options.computers?.();
    let later: Later | undefined;
    for (const copy of record.shape?.away_copies ?? []) {
      if (copy.kept?.removed !== undefined) continue;
      if (computers && !computers.includes(copy.from)) continue;
      const files = dueNames(saves, dueEntries, copy.at).filter(
        (file) => !done.has(leftKey(copy, file)),
      );
      if (files.length === 0) continue;
      const waits = await this.options.left(record.id, copy.from, due, files);
      if (waits) later ??= { ...waits, left: true };
      else for (const file of files) done.add(leftKey(copy, file));
    }
    if (done.size > 0) this.leftDone.set(record.id, done);
    return later;
  }

  /** With the switch off, a removed row's delete takes that kind's saved files alone. */
  private dueSavesOf(
    saves: readonly OutsideFile[],
    cutoff: number,
    label: string | undefined,
  ): OutsideFile[] {
    const cutoffs = this.cutoffs();
    const only = WIDER_OUTSIDE_DELETION ? undefined : label;
    return saves.filter(
      (entry) =>
        (!only || entry.label === only) && entry.at <= (cutoffs.get(entry.label) ?? cutoff),
    );
  }

  /** The task as it is now, unless it went, runs elsewhere than `record` says, or its work is crossing. */
  private whereItWas(record: TaskRecord): TaskRecord | "gone" | "waiting" {
    const now = this.options.task(record.id);
    if (!now) return "gone";
    return now.deviceId !== record.deviceId || now.shape?.computer_move?.phase === "moving"
      ? "waiting"
      : now;
  }

  private moveHoldKey(record: TaskRecord, dueSaved: readonly string[]): string {
    const move = record.shape?.computer_move;
    const movePart = move ? `${move.phase}:${move.from}:${move.to}:${move.at}` : "local";
    return `${record.deviceId ?? RUNS_ON_THIS_MAC}|${movePart}|${dueSaved.join("\0")}`;
  }

  /** The one kind a delete is held to with the switch off; undefined for every kind. */
  private scoped(label: string | undefined): string | undefined {
    return WIDER_OUTSIDE_DELETION ? undefined : label;
  }

  /** What is due of one kind alone. */
  private of(label: string, due: OutsideDue): OutsideDue {
    return {
      kinds: due.kinds.filter((kind) => kind.label === label),
      legacy: due.legacy.filter((item) => item.label === label),
    };
  }

  /** What one place is asked to replace: panels' stores keep to `panelCutoffs`. */
  private dueFor(id: string, due: OutsideDue): OutsideDue {
    if (id !== "panels") return due;
    const cutoffs = this.panelCutoffs();
    return {
      ...due,
      kinds: due.kinds.map((kind) => ({ ...kind, until: cutoffs.get(kind.label) ?? kind.until })),
    };
  }

  /**
   * Panels' stores cannot be told apart by kind, so with the switch off one
   * kind's delete by name leaves them to their days, as before.
   */
  private panelCutoffs(): Map<string, number> {
    if (WIDER_OUTSIDE_DELETION) return this.cutoffs();
    const now = this.options.now();
    const asked = this.options.reads.deleteBefore() ?? Number.NEGATIVE_INFINITY;
    return new Map(
      this.options.kept().map((kind) => [kind.label, Math.max(now - kind.days * DAY_MS, asked)]),
    );
  }

  /** What is due now; undefined when no kind of words is kept for a while. */
  private due(): OutsideDue | undefined {
    const cutoffs = this.cutoffs();
    if (cutoffs.size === 0) return undefined;
    return {
      kinds: this.options.kept().map((kind) => ({
        label: kind.label,
        until: cutoffs.get(kind.label) ?? Number.NEGATIVE_INFINITY,
        note: outsideDataDeletedNote(kind.what),
      })),
      legacy: this.options.legacy(),
    };
  }

  private async visitAll(
    readers: readonly string[],
    mode: { full: boolean; label?: string | undefined },
  ): Promise<Visit[]> {
    const cutoff = this.cutoff();
    // With the switch off, a removed row's delete reaches that kind's words and files alone,
    // and settles no read hour, which other kinds share.
    const scoped = this.scoped(mode.label);
    const all = this.due();
    const due = all && scoped ? this.of(scoped, all) : all;
    if (cutoff === undefined || !due) return [];
    // Listed once a visit first needs it: a pass that reaches only computers that run work lists nothing.
    let listed: Promise<ClaudeFiles> | undefined;
    const claude = () => {
      listed ??= ClaudeFiles.list(this.options.claudeConfigDirs());
      return listed;
    };
    const kept = keptTaskFolders(this.options.paths.keptFilesDir);
    const pass: Pass = {
      due,
      cutoff,
      full: mode.full,
      claude,
      kept,
      ...(mode.label ? { label: mode.label } : {}),
    };
    const visits: Visit[] = [];
    for (const reader of readers) {
      const wordsDue = mode.full || this.options.reads.earliestDue(reader, cutoff) !== undefined;
      let visit: Visit;
      let filesStay = false;
      try {
        ({ visit, filesStay } = await this.visit({ ...pass, reader, wordsDue }));
      } catch (error) {
        this.options.log(
          `[outside-data] ${reader}: ${error instanceof Error ? error.message : String(error)}`,
        );
        visit = "waiting";
      }
      if (visit === "changed" || visit === "unchanged" || holdsNameOnly(visit)) {
        if (!scoped) this.options.reads.settle(reader, cutoff);
      } else if (visit === "gone") {
        this.options.reads.forget(reader);
        this.leftDone.delete(reader);
      }
      // A conversation still working, one this pass could not finish, and
      // one whose computer it could not ask are visited again on the next
      // sweep, whatever their files' age. A saved file alone stays due by itself.
      else if (wordsDue) this.options.reads.retry(reader);
      if (visit === "changed" || visit === "unchanged" || visit === "gone")
        this.unfinished.delete(reader);
      if (!holdsNameOnly(visit)) this.heldMove.delete(reader);
      // Its words are done, and the saved file still there follows.
      visits.push(filesStay && typeof visit === "string" ? "waiting" : visit);
    }
    return visits;
  }

  /** One conversation's due files and words; `filesStay` when its hand-over folder still holds a due file. */
  private async visit(visiting: Visiting): Promise<{ visit: Visit; filesStay: boolean }> {
    const { reader } = visiting;
    if (reader === FIRSTMATE_READER)
      return { visit: await this.visitWords(visiting), filesStay: false };
    const record = this.options.task(reader);
    if (!record) return { visit: "gone", filesStay: false };
    return WIDER_OUTSIDE_DELETION
      ? this.visitTask(record, visiting)
      : this.visitTaskAndLeft(record, visiting);
  }

  /**
   * A task's visit with the switch off: each computer it left removes its due
   * files first, and a copy this pass cannot clear, there or on the far side
   * of a move, keeps their names listed.
   */
  private async visitTaskAndLeft(
    record: TaskRecord,
    visiting: Visiting,
  ): Promise<{ visit: Visit; filesStay: boolean }> {
    const { reader, cutoff, full, label } = visiting;
    let current = this.whereItWas(record);
    if (typeof current === "string") return { visit: current, filesStay: false };
    // Before the skip below, which a left computer that is back must not wait behind.
    const left = await this.clearLeft(record, visiting);
    // A move may have started, or ended, while a left computer answered.
    current = this.whereItWas(record);
    if (typeof current === "string") return { visit: current, filesStay: false };
    const dueSaves = this.dueSavesOf(this.options.reads.filesOf(reader), cutoff, label);
    const listed = () => dueNames(this.options.reads.filesOf(reader), dueSaves);
    const dir = join(crewmateTempDir(this.options.paths, record.id), HANDOVER_IN_DIR_NAME);
    const dueHere = dueInHomeFolder(record, dueSaves, listed());
    // On later sweeps under the same hold, skip rereading conversations or
    // ordering the active computer once every reachable copy is already cleaned.
    if (
      !full &&
      (left || (listed().length > 0 && this.holdsMoveCopy(reader))) &&
      !dueHere.some((file) => existsSync(join(dir, file))) &&
      this.options.reads.earliestDue(reader, cutoff) === undefined &&
      this.heldMove.get(reader) === this.moveHoldKey(current, listed())
    )
      return { visit: left ?? "held", filesStay: false };
    const done = await this.visitTask(current, visiting, left !== undefined);
    if (done.visit !== "changed" && done.visit !== "unchanged") return done;
    current = this.whereItWas(record);
    if (typeof current === "string") return { visit: current, filesStay: done.filesStay };
    if (!left && !(listed().length > 0 && this.holdsMoveCopy(reader))) return done;
    if (!label) this.heldMove.set(reader, this.moveHoldKey(current, listed()));
    return { visit: left ?? "held", filesStay: done.filesStay };
  }

  /** A task's saved files, then its words; `keepListed` while a left computer still holds a due file. */
  private async visitTask(
    record: TaskRecord,
    visiting: Visiting,
    keepListed = false,
  ): Promise<{ visit: Visit; filesStay: boolean }> {
    const { wordsDue } = visiting;
    const { there, filesStay } = await this.visitFiles(record, visiting, keepListed);
    if (there !== undefined && there !== "gone")
      return { visit: wordsDue ? await this.withLeftHere(there, visiting) : there, filesStay };
    if (!wordsDue) return { visit: "unchanged", filesStay };
    // A computer no longer on the list leaves this Mac's copy as all there is, and nothing
    // finishes a line its copying was cut in.
    const task = { record, noWriter: there === "gone" };
    return { visit: await this.visitWords(visiting, task), filesStay };
  }

  /**
   * Files from outside saved into a task's hand-over folder go once their
   * kind's words do. One that stays, such as
   * one another program holds open, keeps its name in the ledger for the
   * next sweep and holds up none of the conversation's words. For a task on
   * a computer that runs work, that computer's visit is `there`, and the
   * folder it left here when it moved there is emptied of them first.
   */
  private async visitFiles(
    record: TaskRecord,
    { reader, due, cutoff, wordsDue, label }: Visiting,
    keepListed = false,
  ): Promise<{ there?: Visit; filesStay: boolean }> {
    // While a move crosses, touching either side's folders races with the pack and could drop a
    // file's name before its packed copy lands on the destination.
    if (this.options.task(record.id)?.shape?.computer_move?.phase === "moving")
      return { there: "waiting", filesStay: true };
    const saves = this.options.reads.filesOf(reader);
    const dueSaves = this.dueSavesOf(saves, cutoff, label);
    const files = dueNames(saves, dueSaves);
    const here = dueInHomeFolder(record, dueSaves, files);
    const staysHere = await removeSavedFiles(this.handedOverTo(record.id), here);
    for (const { error } of staysHere)
      this.options.log(
        `[outside-data] ${reader}'s saved file stays: ${error instanceof Error ? error.message : String(error)}`,
      );
    // With the switch off, a file that stays here holds its conversation's words too.
    if (!WIDER_OUTSIDE_DELETION && staysHere.length > 0)
      return { there: "waiting", filesStay: true };
    const kept = new Set(staysHere.map(({ file }) => file));
    const removedBut = (stays: readonly string[]) => {
      // A move's other copy of the folder still holds them, so their names stay listed.
      // So does a left computer's copy, with the switch off.
      if (keepListed || (here.length > 0 && this.holdsMoveCopy(record.id))) return;
      this.options.reads.savesGone(
        reader,
        dueSaves.filter((save) => !stays.includes(save.file) && !kept.has(save.file)),
      );
      if (this.options.reads.filesOf(reader).length === 0) this.leftDone.delete(reader);
    };
    // With the switch off, a task that moved while a removal was awaited keeps its names listed.
    const moved = () => !WIDER_OUTSIDE_DELETION && typeof this.whereItWas(record) === "string";
    if (moved()) return { there: "waiting", filesStay: true };
    if (!record.deviceId) {
      removedBut([]);
      return { filesStay: staysHere.length > 0 };
    }
    // Its conversation is on the computer that runs it: that computer replaces it there.
    const store =
      WIDER_OUTSIDE_DELETION && wordsDue && this.options.reads.mayBeInStore(reader, due.kinds);
    await this.options.reads.rememberFilesDueOnReturn(reader, this.handedOverTo(record.id), here);
    const answer = await this.options.placed(record, { ...due, store }, files, !wordsDue);
    // Not asked yet, so the files are still there.
    if (answer === "unasked") return { there: "waiting", filesStay: files.length > 0 };
    if (typeof answer === "object" && "until" in answer) return { there: answer, filesStay: false };
    const { visit, stays, storeWent } =
      typeof answer === "object"
        ? answer
        : { visit: answer, stays: [] as readonly string[], storeWent: false };
    if (moved()) return { there: "waiting", filesStay: true };
    // With that computer no longer on the list (`gone`), nothing can reach a file saved there, so
    // it leaves the ledger as a removed one does.
    removedBut(stays);
    if (storeWent) this.options.reads.storeWent(reader);
    return { there: visit, filesStay: stays.length > 0 || staysHere.length > 0 };
  }

  /** A task's hand-over folder on this computer. */
  private handedOverTo(taskId: string): string {
    return join(crewmateTempDir(this.options.paths, taskId), HANDOVER_IN_DIR_NAME);
  }

  /** The hand-over files due words name go first, but for those the ledger lists, which have days of their own. */
  private async removeNamed(taskId: string, named: readonly string[]): Promise<void> {
    if (!WIDER_OUTSIDE_DELETION) return;
    const listed = this.options.reads.filesOf(taskId).map(({ file }) => file);
    await removeNamedFiles(this.handedOverTo(taskId), named, listed);
  }

  /** The words due in the files a conversation is saved in on this computer: a task's, or the first mate's without one. */
  private async visitWords(
    visiting: Visiting,
    task?: { record: TaskRecord; noWriter: boolean },
  ): Promise<Visit> {
    const { reader, due, cutoff, full, claude } = visiting;
    const record = task?.record;
    const noWriter = task?.noWriter ?? false;
    const rule = dueRule(due.kinds);
    const legacy = due.legacy;
    const { reads } = this.options;
    const dir = record && join(this.options.paths.crewmatesDir, record.id);
    // Asked before listing: a conversation still working is visited again on the next minute's sweep.
    if (this.options.conversations.busy(reader)) return "waiting";
    // No conversation holds these: a command or the app wrote each, beside it.
    const outputs = new Set(record ? await this.outputsHere(visiting) : []);
    const listed = await claude();
    const conversation = dir
      ? await conversationFiles(
          {
            dir,
            ...(record?.sessionFile ? { token: record.sessionFile } : {}),
            // A sweep looks where the session ran; the captain's delete looks everywhere.
            ...(full || !record ? {} : { cwd: record.worktreeDir }),
          },
          listed,
        )
      : await this.firstmateFiles(listed, full);
    const files = [...conversation, ...outputs];
    const since = full ? undefined : this.options.reads.earliestDue(reader, cutoff);
    const cleared = this.unfinished.get(reader) ?? new ClearedFiles();
    this.unfinished.set(reader, cleared);
    const { due: found, unread, named } = await cleared.dueIn(files, { ...due, noWriter }, since);
    if (record) await this.removeNamed(record.id, named);
    const { store, due: dueFiles } =
      record && WIDER_OUTSIDE_DELETION
        ? await storeDue(
            crewmateSessionsDir(this.options.paths, record.id),
            found,
            reads.mayBeInStore(reader, due.kinds),
            outputs,
          )
        : { due: found };
    let changed = 0;
    if (store || dueFiles.length > 0) {
      // The first mate keeps every conversation it ever had, and words read
      // a month ago sit in ones it left long since. Letting go of the live
      // conversation for those makes its next turn open it again, read the
      // whole context again and wait for the client: only its own files need it.
      const live =
        reader === FIRSTMATE_READER ? this.firstmateLive() : (file: string) => !outputs.has(file);
      const liveDue = dueFiles.filter((due) => live(due.file)).length;
      if (store || liveDue > 0) {
        if (!(await this.options.conversations.release(reader))) return "waiting";
        this.options.log(
          `[outside-data] ${reader}: let go of its conversation to rewrite ${liveDue} of its files (${dueFiles.length} due)`,
        );
      }
      if (store) {
        if (this.options.conversations.held(reader)) return "waiting";
        // Before the text that says it is due: what cannot go now is found due again.
        await removeStore(store, this.options.paths.worktreeTrashDir);
        reads.storeWent(reader);
        this.options.log(
          `[outside-data] ${reader}: removed its Antigravity conversations, so its next turn starts a new one`,
        );
        changed += 1;
      }
      const written = await writeDue(
        dueFiles,
        { ...rule, noWriter },
        legacy,
        // A file the live conversation opened since it was listed waits for a later sweep, and so
        // does an output while a turn since then may run the command that writes it.
        () =>
          (dueFiles.some((due) => live(due.file)) && this.options.conversations.held(reader)) ||
          (dueFiles.some((due) => outputs.has(due.file)) &&
            this.options.conversations.busy(reader)),
      );
      if (!written.finished) return "waiting";
      if (reader === FIRSTMATE_READER && liveDue === 0 && written.changed.length > 0)
        this.options.log(
          `[outside-data] ${reader}: rewrote ${written.changed.length} earlier conversation files and kept its conversation open`,
        );
      changed += written.replaced;
    }
    if (unread.length > 0) throw new Error(unread.join("; "));
    if (await dueInRunning(this.options.running?.(reader) ?? [], rule, legacy, this.options.now()))
      return "waiting";
    // Without a store now, one it begins later holds none of what is due.
    if (WIDER_OUTSIDE_DELETION && reads.mayBeInStore(reader, due.kinds)) reads.storeWent(reader);
    return changed ? "changed" : "unchanged";
  }

  /** The outputs a task saved here apart from its conversation, its kept working files' included. */
  private async outputsHere({ reader, kept }: Visiting): Promise<string[]> {
    if (!WIDER_OUTSIDE_DELETION) return [];
    return [
      ...(await savedOutputs(join(this.options.paths.crewmatesDir, reader))),
      ...(await keptOutputs(kept.get(reader))),
    ];
  }

  /**
   * What a visit to a task elsewhere came to, with the outputs it saved here
   * before it moved there replaced too: nothing of it runs here to write them.
   */
  private async withLeftHere(there: Exclude<Visit, "gone">, visiting: Visiting): Promise<Visit> {
    if (!WIDER_OUTSIDE_DELETION) return there;
    const { kinds, legacy } = visiting.due;
    const rule = dueRule(kinds);
    const { due, unread, named } = await dueAmong(await this.outputsHere(visiting), rule, legacy);
    const { reader } = visiting;
    const { reads } = this.options;
    const listed = new Set(reads.filesOf(reader).map(({ file }) => file));
    await reads.rememberFilesDueOnReturn(
      reader,
      this.handedOverTo(reader),
      named.filter((file) => !listed.has(file)),
    );
    const written = due.length > 0 ? await writeDue(due, rule, legacy) : undefined;
    if (unread.length > 0) throw new Error(unread.join("; "));
    if (written && !written.finished) return typeof there === "string" ? "waiting" : there;
    return written?.replaced && there === "unchanged" ? "changed" : there;
  }

  /**
   * The files the first mate's seat resumes from: the current Claude
   * session's transcript, its outputs and the app's copy, and the Pi
   * session file, each named by its id. Read again at each call, as a new
   * session can start while the pass runs.
   */
  private firstmateLive(): (file: string) => boolean {
    return (file) => {
      const piFile = this.options.firstmateSessionFile?.();
      const ids = [
        ...this.options.firstmateClaudeSessions(),
        ...(piFile ? [basename(piFile, ".jsonl")] : []),
      ].filter((id) => id.length > 0);
      const name = basename(file);
      const folders = file.split(sep);
      return ids.some((id) => name.startsWith(id) || folders.includes(id));
    };
  }

  /** Whether a computer move of the task still holds another copy of its hand-over folder. */
  private holdsMoveCopy(taskId: string): boolean {
    const move = this.options.task(taskId)?.shape?.computer_move;
    if (moveHoldsAnotherCopy(move, this.options.computers?.())) return true;
    return (
      (move?.phase === "undoing" || move?.phase === "retiring") &&
      hasMovePack(join(this.options.paths.crewmatesDir, taskId, "move"))
    );
  }

  private async firstmateFiles(claude: ClaudeFiles, full: boolean): Promise<string[]> {
    const { paths } = this.options;
    const files = conversationTexts(await placeFiles("data", paths.userData, "conversation"));
    const ids = new Set([
      ...sessionIdsIn(paths.firstmateClaudeDir),
      ...this.options.firstmateClaudeSessions(),
    ]);
    const cwd = full ? undefined : paths.firstmateHomeDir;
    for (const id of ids) files.push(...claude.filesOf(id, cwd));
    return files;
  }
}

/** A newer file unpacked from a reachable worker wins over the old home copy, but must still be within its own days. */
export async function prepareReturnedHandover<T>(
  reads: OutsideReads,
  taskId: string,
  dir: string,
  restore: () => Promise<T>,
  dueNow: () => readonly string[],
): Promise<T> {
  const remove = async (files: readonly string[]) => {
    const stays = await removeSavedFiles(dir, files);
    if (stays.length)
      throw new Error("a due hand-over file could not be removed", { cause: stays[0]?.error });
  };
  await remove(reads.filesDueOnReturn(taskId));
  const result = await restore();
  await remove(dueNow());
  reads.clearFilesDueOnReturn(taskId);
  return result;
}
