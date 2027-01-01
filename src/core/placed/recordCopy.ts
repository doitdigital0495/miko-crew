import { type Dirent, readdirSync, rmSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { speaksRecordRefresh } from "@shared/contractFeatures";
import { SESSION_COPY_FROM_MAX, SESSION_COPY_NAMES_MAX } from "@shared/work";
import { CREW_HOME_NAME, isCrewSignIn } from "../antigravity/antigravityHomes";
import { contractChange, listsChange } from "../connection/contractChanges";
import { moveInside, plainFiles, writeInside } from "../files/noFollow";
import { dueIn, rewriteOutsideData, textFilesUnder } from "../integrations";
import { errorText } from "../personal/errorText";
import { lstat } from "../plainFs";
import { isStagedRecordPath, removeStaging } from "../session/stagingFolders";
import { conversationNameOf, stillAt, withUnpacked } from "../storage/packedSession";
import { claudeCallsBetween } from "../storage/sessionReader";
import { forgetSlimmed, isSlimmedMarker, readSlimmed } from "../storage/slimmedMarker";
import type { WorkDevices } from "./workDevices";

/**
 * This Mac's copy of one task's conversation record held on a computer that
 * runs work (docs/helper.md, "The record's copy"): brought up to that
 * computer's from where each file's copy ends, one copy at a time, its
 * orders sharing one lane per computer with every other record's there
 * (`WorkDevices.askCopy`, #1958), with live copies during a turn coalesced
 * to at most one start per second, and a file that computer wrote again
 * shorter copied whole. A copy that fails stops the live copies until a
 * copy that is not live brings the record home (INF-4240). Staged skill
 * folders are never written or named here; if an older computer still sends
 * them, their offsets are kept in memory only, long enough for the copy to
 * finish. A computer whose copy leaves them out
 * (`record-copy-leaves-staged.md`) also has this Mac's earlier staged copies
 * removed (#1997). A copy whose answer brings nothing new while the computer
 * says there is more fails rather than ask again, so a turn's end never waits
 * on it for ever.
 */

/** Computers whose copy leaves staged skills out (`record-copy-leaves-staged.md`, #1997). */
const RECORD_COPY_LEAVES_STAGED = contractChange("record-copy-leaves-staged");

/** Computers that take every name of a record in one order (`record-copy-names-all.md`). */
const RECORD_COPY_NAMES_ALL = contractChange("record-copy-names-all");

/** Live copies share at most one start per second; a turn's end always flushes. */
const LIVE_COPY_MS = 1_000;

/** A file of this Mac's copy, with where it ends. */
type HeldFile = { name: string; offset: number };

function scheduleCopy(ms: number, run: () => void): () => void {
  const timer = setTimeout(run, ms);
  timer.unref();
  return () => clearTimeout(timer);
}

export type RecordCopyOptions = {
  readonly task: string;
  readonly deviceId: string;
  readonly devices: WorkDevices;
  readonly now: () => number;
  /** One-shot copy delay; answers its own cancel. Tests drive it with the same clock as now. */
  readonly schedule?: (ms: number, run: () => void) => () => void;
  readonly log: (line: string) => void;
  /** The conversation is held here and not closed, so live copies may go on. */
  readonly following: () => boolean;
  /**
   * A Claude call there is announced and its result has not arrived, or it
   * ended and this Mac's copy holds the call but not yet its result.
   */
  readonly callOpen: () => boolean;
};

export class RecordCopy {
  /** The record's copy, one at a time. */
  private copying: Promise<void> = Promise.resolve();
  /** A trailing live copy, coalesced while a copy is scheduled or in flight. */
  private timer: (() => void) | undefined;
  private live: Promise<void> | undefined;
  private pending = false;
  private copiedAt = Number.NEGATIVE_INFINITY;
  /**
   * Where each staged file an older work computer sent ends, per copy folder,
   * kept across copies so it is not sent again; none is written here.
   */
  private skippedStaged: { dir: string; offsets: Map<string, number> } | undefined;
  /** How far each file of the copy was read for its calls, by its path. */
  private readonly callsReadTo = new Map<string, number>();
  /** The Claude calls the copy holds, and those whose results it holds. */
  private readonly calls = new Set<string>();
  private readonly results = new Set<string>();
  /**
   * The last copy failed: live copies wait until a copy that is not live - a
   * turn's end, a reconnect or the session's release - brings the record
   * home, so a copy that computer refused is not asked again every second
   * while a call's result is missing here (INF-4240).
   */
  private failed = false;

  /** The record folder whose staged copies went, for a computer that sends none. */
  private droppedStaged: string | undefined;

  /** `dir` is where this Mac keeps the copy: its open session's record folder. */
  constructor(
    private readonly options: RecordCopyOptions,
    public dir: string,
  ) {}

  /** Claude may announce a call before its refreshable transcript has reached disk. */
  growing(): boolean {
    return (
      this.options.callOpen() &&
      speaksRecordRefresh(this.options.devices.version(this.options.deviceId)?.contract ?? "")
    );
  }

  /**
   * This Mac's copy holds one of these Claude calls but not yet its result.
   * The client reports a call's end as it streams the result, and can write
   * that result to its transcript afterwards, even after its next request
   * has started, so a finished call can lack its result here until a later
   * copy. The copy is read once for the whole set, however many calls a
   * turn has ended (INF-3705).
   */
  awaitsAnyResult(callIds: ReadonlySet<string>): boolean {
    if (callIds.size === 0) return false;
    this.readCalls();
    for (const id of callIds) if (this.calls.has(id) && !this.results.has(id)) return true;
    return false;
  }

  /**
   * Reads the calls and results the copy took in since the last read, from
   * the record's own transcripts at the top of its folder, never the skills
   * a session staged beside them.
   */
  private readCalls(): void {
    for (const { path, offset } of transcripts(this.dir)) {
      const read = this.callsReadTo.get(path) ?? 0;
      // A file copied whole again shorter is read again from its start.
      const from = offset < read ? 0 : read;
      if (offset === from) continue;
      const found = claudeCallsBetween(path, from, offset);
      for (const id of found.calls) this.calls.add(id);
      for (const id of found.results) this.results.add(id);
      this.callsReadTo.set(path, from + found.bytes);
    }
  }

  /** That computer's copy leaves its staged skills out (`record-copy-leaves-staged.md`). */
  private leavesStaged(): boolean {
    return listsChange(
      this.options.devices.version(this.options.deviceId)?.changes,
      RECORD_COPY_LEAVES_STAGED,
    );
  }

  /**
   * Whether this copy asks without the staged skills: only of a computer
   * whose copy leaves them out, since an older one would ignore the ask and
   * send whole every staged file this Mac's copy then no longer names. From
   * such a computer, the staged copies this Mac's copy holds, earlier
   * versions' included, go at its first copy: nothing here reads them
   * (#1997).
   */
  private async dropStaged(dir: string): Promise<boolean> {
    if (!this.leavesStaged()) {
      this.droppedStaged = undefined;
      return false;
    }
    if (this.droppedStaged === dir) return true;
    await removeStaging(dir);
    this.droppedStaged = dir;
    return true;
  }

  /** How many files one order to that computer may name. */
  private namesLimit(): number {
    return listsChange(
      this.options.devices.version(this.options.deviceId)?.changes,
      RECORD_COPY_NAMES_ALL,
    )
      ? SESSION_COPY_NAMES_MAX
      : SESSION_COPY_FROM_MAX;
  }

  private skippedFor(dir: string): Map<string, number> {
    if (this.skippedStaged?.dir !== dir) this.skippedStaged = { dir, offsets: new Map() };
    return this.skippedStaged.offsets;
  }

  /** Coalesced copies outside the event lane, repeated while a call's transcript can still grow. */
  duringTurn(): void {
    if (
      this.failed ||
      !this.options.following() ||
      !this.options.devices.inReach(this.options.deviceId)
    )
      return;
    this.pending = true;
    if (this.timer !== undefined || this.live) return;
    const delay = Math.min(
      LIVE_COPY_MS,
      Math.max(0, this.copiedAt + LIVE_COPY_MS - this.options.now()),
    );
    this.timer = (this.options.schedule ?? scheduleCopy)(delay, () => {
      this.timer = undefined;
      this.live = this.copy()
        .catch(() => undefined) // copy() records the failure; turn end, reconnect and release retry.
        .finally(() => {
          this.live = undefined;
          if (this.pending || this.growing()) this.duringTurn();
        });
    });
  }

  cancelLive(): void {
    this.timer?.();
    this.timer = undefined;
    this.pending = false;
  }

  /**
   * Brings this Mac's copy of the conversation's record up to the
   * computer's, from where each file's copy ends; a file the computer
   * rewrote shorter is rewritten from where it differs.
   */
  copy(): Promise<void> {
    this.cancelLive();
    const { task, deviceId, devices } = this.options;
    const recordDir = this.dir;
    const run = this.unpacked(recordDir, async () => {
      this.copiedAt = this.options.now();
      await this.copySlimmedWhole(recordDir);
      const withoutStaged = await this.dropStaged(recordDir);
      let refresh = speaksRecordRefresh(devices.version(deviceId)?.contract ?? "");
      const limit = this.namesLimit();
      const naming = new CopyNames(this.skippedFor(recordDir), limit);
      try {
        let more = true;
        while (more) {
          let named = 0;
          const answer = await devices.askCopy(deviceId, async () => {
            const from = naming.from(await this.held(recordDir));
            named = from.length;
            return [
              {
                task,
                from,
                ...(refresh ? { refresh: true } : {}),
                ...(withoutStaged ? { withoutStaged: true as const } : {}),
              },
            ];
          });
          let nonStaged = false;
          let advanced = false;
          for (const file of answer.files) {
            if (naming.brings(file)) advanced = true;
            if (naming.skipStaged(file)) continue;
            nonStaged = true;
            if (!(await writeAt(recordDir, file))) naming.refuse(file);
          }
          refresh = false;
          more = answer.more && answer.files.length > 0 && (nonStaged || named < limit);
          if (more && !advanced) throw new Error(STALLED);
        }
      } catch (caught) {
        this.failed = true;
        throw caught;
      }
      this.failed = false;
    });
    this.copying = run.catch((caught: unknown) =>
      this.options.log(`could not copy ${task}'s record home: ${errorText(caught)}`),
    );
    return run;
  }

  /**
   * A conversation slimmed here, or slimmed there as here, no longer ends
   * where that computer's does once either is added to: it is copied whole
   * before the next piece of it is asked for (docs/task-retention.md, "The
   * limit on packed conversations").
   */
  private async copySlimmedWhole(recordDir: string): Promise<void> {
    const names = Object.keys((await readSlimmed(recordDir))?.files ?? {});
    if (names.length === 0) return;
    const { short } = await this.whole(recordDir, names);
    await forgetSlimmed(
      recordDir,
      names.filter((name) => !short.includes(name)),
    );
  }

  /**
   * Brings this Mac's copy up to that computer's where neither copy is a
   * longer piece of the other, since words were replaced in each apart: every
   * text file held here is copied whole first, and one that computer does not
   * hold stays as it is. The Antigravity program's own store keeps one name
   * in every conversation, so the one here may be another conversation's.
   */
  async copyAgain(): Promise<void> {
    const names = textFilesUnder(this.dir)
      .map((file) => recordName(this.dir, file))
      .filter(
        (name) =>
          !isStagedRecordPath(name) &&
          !isSlimmedMarker(name) &&
          name.split("/")[0] !== CREW_HOME_NAME,
      );
    if (names.length > 0) {
      const { short } = await this.copyWhole(names);
      // i18n-exempt: kept in this Mac's log until the next contact tries again
      if (short.length > 0) throw new Error("its record did not come home whole");
    }
    await this.copy();
  }

  /**
   * Replaces the words from outside due under `rule` in this copy: each file
   * that computer replaced (`changed`), and any file of this copy that still
   * holds some, from a pass a drop cut short, or cannot be read, is copied
   * whole; one that computer no longer holds is replaced here. Answers
   * whether any file was due here, and whether a drop cut the copy short.
   */
  async replaceDue(
    changed: readonly string[],
    rule: Parameters<typeof dueIn>[1],
    legacy: Parameters<typeof dueIn>[2],
  ): Promise<{ any: boolean; short: boolean }> {
    const names = new Set(changed);
    const recordDir = this.dir;
    for (const file of textFilesUnder(recordDir))
      if (await dueIn(file, rule, legacy, undefined).catch(() => true))
        names.add(recordName(recordDir, file));
    if (names.size === 0) return { any: false, short: false };
    const copied = await this.copyWhole([...names]);
    for (const name of copied.absent)
      await rewriteOutsideData(stillAt(join(recordDir, ...name.split("/"))), rule, legacy);
    return { any: true, short: copied.short.length > 0 };
  }

  /**
   * These files of the record, copied whole after that computer wrote them
   * again shorter: each is written beside this Mac's copy and put in its
   * place once whole, so the copy never mixes old and new words, while the
   * rest of the record is copied on as usual. Answers the files that
   * computer does not hold, and those a drop cut short.
   */
  copyWhole(names: readonly string[]): Promise<{ absent: string[]; short: string[] }> {
    const recordDir = this.dir;
    const run = this.unpacked(recordDir, () => this.whole(recordDir, names));
    this.copying = run.then(
      () => undefined,
      (caught: unknown) =>
        this.options.log(
          `could not copy ${this.options.task}'s record home whole: ${errorText(caught)}`,
        ),
    );
    return run;
  }

  /** `copyWhole`'s work, for a copy that already has its turn. */
  private async whole(
    recordDir: string,
    names: readonly string[],
  ): Promise<{ absent: string[]; short: string[] }> {
    const { task, deviceId, devices } = this.options;
    const staging = `${recordDir}.whole`;
    const wanted = new Map(names.map((name) => [name, 0]));
    const whole = new Set<string>();
    const seen = new Set<string>();
    rmSync(staging, { recursive: true, force: true });
    const withoutStaged = await this.dropStaged(recordDir);
    const limit = this.namesLimit();
    const naming = new CopyNames(this.skippedFor(recordDir), limit);
    try {
      let more = true;
      while (more) {
        let named = 0;
        const answer = await devices.askCopy(deviceId, async () => {
          const from = naming.from(
            (await this.held(recordDir)).filter(
              (file) => !wanted.has(file.name) || whole.has(file.name),
            ),
            // A file not yet begun comes from its start whether it is named or not.
            [...wanted]
              .filter(([name, offset]) => offset > 0 && !whole.has(name) && !naming.refused(name))
              .map(([name, offset]) => ({ name, offset })),
          );
          named = from.length;
          return [{ task, from, ...(withoutStaged ? { withoutStaged: true as const } : {}) }];
        });
        let nonStaged = false;
        let advanced = false;
        for (const file of answer.files) {
          if (naming.brings(file)) advanced = true;
          if (naming.skipStaged(file)) continue;
          nonStaged = true;
          if (!wanted.has(file.name)) {
            if (!(await writeAt(recordDir, file))) naming.refuse(file);
            continue;
          }
          if (whole.has(file.name)) continue;
          seen.add(file.name);
          if (!(await writeAt(staging, file))) {
            naming.refuse(file);
            continue;
          }
          const end = file.offset + Buffer.byteLength(file.data, "base64");
          wanted.set(file.name, end);
          if (end < file.size) continue;
          if (!(await moveInside(join(staging, ...file.name.split("/")), recordDir, file.name))) {
            naming.refuse(file);
            continue;
          }
          whole.add(file.name);
        }
        more = answer.more && answer.files.length > 0 && (nonStaged || named < limit);
        if (more && !advanced) throw new Error(STALLED);
      }
    } finally {
      rmSync(staging, { recursive: true, force: true });
    }
    return {
      absent: names.filter((name) => !seen.has(name)),
      short: names.filter((name) => seen.has(name) && !whole.has(name)),
    };
  }

  /**
   * Runs a copy after the ones asked before it, with this Mac's copy unpacked:
   * a closed task's may be packed (docs/task-retention.md), while the computer
   * names each file, and says where it ends, as it stands there.
   */
  private unpacked<T>(dir: string, copy: () => Promise<T>): Promise<T> {
    return this.copying.then(() => withUnpacked(dir, copy));
  }

  /** Every non-staged file of this Mac's copy, by its path under the record's folder. */
  private held(dir: string): Promise<HeldFile[]> {
    return copiedFiles(dir);
  }
}

// i18n-exempt: kept in this Mac's log until the next contact tries again
const STALLED = "its record stopped arriving before it was whole";

/**
 * What one copy names in `from`, order by order: the files it refused, the
 * files of this Mac's copy, and, while one order has room, the staged files an
 * older computer sent, so it does not send them again. A computer that takes
 * fewer names than this copy holds is named the largest, so what it sends
 * again from the start is as small as can be and the rest of the record still
 * fits beside it.
 */
class CopyNames {
  /**
   * The files this Mac refused to write in this copy, at the size that
   * computer sent: named as held whole, so it sends them no more and a piece
   * that filled an order's budget never comes back in every order.
   */
  private readonly refusals = new Map<string, number>();
  /** `skipped`: where each staged file that computer sent ends (`RecordCopy.skippedFor`). */
  private readonly skipped: Map<string, number>;
  /** How many files one order may name. */
  private readonly limit: number;
  /** Where each file of this Mac's copy ends, named or not. */
  private ends = new Map<string, number>();

  constructor(skipped: Map<string, number>, limit: number) {
    this.skipped = skipped;
    this.limit = limit;
  }

  from(
    held: readonly HeldFile[],
    also: readonly { name: string; offset: number }[] = [],
  ): { name: string; offset: number }[] {
    this.ends = new Map([...held, ...also].map((file) => [file.name, file.offset]));
    const refused = [...this.refusals].map(([name, offset]) => ({ name, offset }));
    let files = held.filter((file) => !this.refusals.has(file.name));
    const fit = Math.max(0, this.limit - refused.length - also.length);
    if (files.length > fit) files = files.toSorted((a, b) => b.offset - a.offset).slice(0, fit);
    const base = [...files, ...refused, ...also];
    const room = Math.max(0, this.limit - base.length);
    return [
      ...base,
      ...[...this.skipped].slice(0, room).map(([name, offset]) => ({ name, offset })),
    ].slice(0, this.limit);
  }

  /** Whether a sent piece reaches past what this copy had of its file. */
  brings(file: { name: string; offset: number; data: string }): boolean {
    const end = file.offset + Buffer.byteLength(file.data, "base64");
    const had = this.ends.get(file.name) ?? this.skipped.get(file.name);
    return had === undefined || end > had;
  }

  /** Whether `file` is a staged one, which is noted and left unwritten. */
  skipStaged(file: { name: string; offset: number; data: string }): boolean {
    if (!isStagedRecordPath(file.name)) return false;
    this.skipped.set(file.name, file.offset + Buffer.byteLength(file.data, "base64"));
    return true;
  }

  refuse(file: { name: string; size: number }): void {
    this.refusals.set(file.name, file.size);
  }

  refused(name: string): boolean {
    return this.refusals.has(name);
  }
}

/** A file's name in the record, the same whether this Mac keeps it packed or not. */
function recordName(dir: string, file: string): string {
  return relative(dir, conversationNameOf(file)).split(sep).join("/");
}

function transcripts(dir: string): { path: string; offset: number }[] {
  let entries: Dirent[];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((entry) => {
    if (!entry.isFile() || !entry.name.endsWith(".jsonl")) return [];
    const path = join(dir, entry.name);
    try {
      return [{ path, offset: statSync(path).size }];
    } catch {
      return [];
    }
  });
}

/**
 * Every plain non-staged file under `dir`, by its path there, with where it
 * ends. A link is none of this Mac's copy: the computer sends the file anew,
 * `writeAt` refuses it, and the copy names it from then on at the size sent
 * (`CopyNames.refuse`).
 */
async function copiedFiles(dir: string): Promise<HeldFile[]> {
  const names = (await plainFiles(dir, isStagedRecordPath)).filter((n) => !isSlimmedMarker(n));
  const files: HeldFile[] = [];
  for (const name of names)
    for (const offset of await fileEnd(join(dir, ...name.split("/")))) files.push({ name, offset });
  return files;
}

async function fileEnd(path: string): Promise<number[]> {
  const stats = await lstat(path).catch(() => undefined);
  return stats?.isFile() ? [stats.size] : [];
}

/**
 * Writes a piece of a file that computer sent into this Mac's copy, never
 * through a link (`writeInside`) and never at the Antigravity sign-in's
 * path (`isCrewSignIn`): a computer whose copy still sends it would keep the
 * account's token here, or write it into the file a run here hard-linked to
 * this Mac's own account on Windows.
 */
function writeAt(
  dir: string,
  file: { name: string; size: number; offset: number; data: string },
): Promise<boolean> {
  if (isCrewSignIn(file.name)) return Promise.resolve(false);
  return writeInside(dir, file.name, file);
}
