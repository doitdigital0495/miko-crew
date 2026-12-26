import { Worker } from "node:worker_threads";
import { sourceIdentitySchema } from "@shared/selfSource";
import { z } from "zod";
import {
  type FreezeIncident,
  type FreezeLine,
  freezeIncidentSchema,
  nativeStackSchema,
} from "./freezeRecorder";
import { RECORD_FILE_SOURCE } from "./recordFile";

/**
 * The freeze recorder's per-version tally (docs/freeze-recorder.md, "The
 * per-version tally"; INF-3044's plan): every stall each installed version
 * had, across every run on this computer, beside the bounded record and
 * never cut short by it. Each stall counts toward the version in its own
 * build identity, so an unfinished stall recovered at the next start counts
 * for the version that had it. When the app first starts on a new version,
 * the earlier versions are taken out of the tally whole as their summaries.
 * The tally lives on a thread of its own, which reads, counts and writes it:
 * written whole every minute, a tally of alpha.131's size, 8 MB, held the
 * main thread 10 ms on a fast core and up to 120 ms on an efficiency core.
 */

/**
 * How many call paths a version keeps, those with the most stall time. A
 * tally with no bound reached 25,000 paths and 48 MB in three days, most of
 * them seen once; its first 2,000 held 84% of the stall time in 3.5 MB.
 */
export const LOCATIONS_KEPT = 2_000;
/**
 * How far past `LOCATIONS_KEPT` a version grows before the paths with the
 * least time leave: room for a new path to be seen again before it is judged.
 */
export const LOCATIONS_SLACK = 500;

const locationSchema = z.object({
  /** The captured call path, innermost first; empty when none was captured. */
  frames: z.array(
    z.object({ name: z.string(), file: z.string(), line: z.number(), column: z.number() }),
  ),
  stalls: z.number().int().nonnegative(),
  stallMs: z.number().int().nonnegative(),
  cpuMs: z.number().int().nonnegative(),
  /**
   * Garbage collection time summed from its stalls' `gc` readings, part of
   * `stallMs` and `cpuMs`, never added to them; absent on a location kept
   * before it was counted, whose earlier stalls' collections are unknown.
   */
  gcMs: z.number().int().nonnegative().optional(),
  longestMs: z.number().int().nonnegative(),
  firstAt: z.string(),
  lastAt: z.string(),
  /** How many of its stalls carried each uncertain mark. */
  waited: z.number().int().nonnegative(),
  late: z.number().int().nonnegative(),
});
export type FreezeLocation = z.infer<typeof locationSchema>;

/**
 * A stall whose native stack was sampled (docs/freeze-recorder.md, "The
 * native sample"). It is kept by stall, never by location: a location's
 * JavaScript names are read after such a wait, so one location can hold many
 * different waits. `wallMs` is absent for a stall that never finished.
 */
const sampledStallSchema = nativeStackSchema.extend({
  incidentId: z.string(),
  at: z.string(),
  wallMs: z.number().int().nonnegative().optional(),
});
export type SampledStall = z.infer<typeof sampledStallSchema>;

/** The sampled stalls each version keeps: the unfinished ones first, then the longest. */
export const SAMPLED_STALLS_MAX = 20;

const versionSchema = z.object({
  version: z.string(),
  build: sourceIdentitySchema.optional(),
  /** Runs of this version the recorder started. */
  runs: z.number().int().nonnegative(),
  /** Time those runs were awake, on the monotonic clock, which a sleeping computer stops. */
  runningMs: z.number().nonnegative(),
  /** Completed stalls, their time between heartbeats and their main thread processor time. */
  stalls: z.number().int().nonnegative(),
  stallMs: z.number().int().nonnegative(),
  cpuMs: z.number().int().nonnegative(),
  /** Stalls that never finished: no duration, processor time or call path is known. */
  interrupted: z.number().int().nonnegative(),
  firstAt: z.string().optional(),
  lastAt: z.string().optional(),
  /** The captured locations kept, most time first when summarized. */
  locations: z.array(locationSchema),
  /**
   * The stalls of the locations that left to keep `LOCATIONS_KEPT`, which the
   * version's own counts still hold; absent when none left. A location seen
   * again after it left starts from nothing.
   */
  dropped: z
    .object({
      stalls: z.number().int().nonnegative(),
      stallMs: z.number().int().nonnegative(),
      cpuMs: z.number().int().nonnegative(),
    })
    .optional(),
  /** How many times a location left, one that came back counted again. */
  droppedLocations: z.number().int().positive().optional(),
  /** Absent on a tally kept before stalls were sampled, and when none was. */
  sampled: z.array(sampledStallSchema).optional(),
  /** The longest completed stall, or the newest unfinished one when none completed. */
  example: freezeIncidentSchema.optional(),
});
export type VersionTally = z.infer<typeof versionSchema>;

/**
 * The locations a version's summary lists, those with the most time first.
 * One alpha's 6,500 locations made a saved report of 13.46 million characters
 * (INF-17426). In the 25 longest summaries one computer had kept, 200 held
 * about half or more of the version's stall time, and each later location
 * under a thousandth of it.
 */
export const SUMMARY_LOCATIONS_MAX = 200;

/** The locations past `SUMMARY_LOCATIONS_MAX`, so what is listed and what is not add up to the version's stalls. */
const otherLocationsSchema = z.object({
  locations: z.number().int().positive(),
  stalls: z.number().int().nonnegative(),
  stallMs: z.number().int().nonnegative(),
  cpuMs: z.number().int().nonnegative(),
});

const summarySchema = versionSchema.extend({
  example: freezeIncidentSchema,
  /** Absent when every location is listed, and on a summary saved before the list had a bound. */
  otherLocations: otherLocationsSchema.optional(),
});

/** One version's tally, its locations most time first, as the first mate hears it. */
export type VersionSummary = z.infer<typeof summarySchema>;

/**
 * How long stopping waits for the tally's thread to write what is left. A
 * physical bound, not a judgment: the write of a tally of alpha.131's size
 * took at most 120 ms on an efficiency core, and a thread that cannot
 * finish never holds the app's quit longer than this.
 */
const STOP_WAIT_MS = 2_000;

/**
 * The tally's thread, run from source as the watchdog is. It reads the file
 * as it starts, before any message, so what the recorder sends counts on top
 * of what earlier runs kept; a file it cannot read, or one damaged anywhere,
 * starts it empty, so a summary never passes a list with a hole in it for a
 * whole one. Messages come in the order the main thread sent them. It writes
 * the file whole, through a temporary file renamed over it, only when
 * something changed, and says it stopped through `stopped`.
 *
 * Every thread's JavaScript objects share one 4 GB region in Electron, and
 * V8 ends the whole app when an object finds no unbroken gap there. So the
 * whole file is never one string or one parse, on the way in or out: a file
 * is read as bytes, which live outside that region, each location is parsed
 * on its own, and the disk is handed each location's own bytes
 * (./recordFile.ts; INF-17426).
 */
// i18n-exempt: code the tally's thread runs
export const TALLY_SOURCE = String.raw`
const { parentPort, workerData } = require("node:worker_threads");
const fs = require("node:fs");
const { path, current, build, stopped, kept, slack, sampledMax, locationsMax } = workerData;
${RECORD_FILE_SOURCE}
// Each version's counts, its locations aside.
const versions = new Map();
// Each version's locations by call path.
const locations = new Map();
let dirty = false;
const keyOf = (frames) => JSON.stringify(frames);
const counts = (one, names) => names.every((name) => typeof one[name] === "number");
const VERSION_COUNTS = ["runs", "runningMs", "stalls", "stallMs", "cpuMs", "interrupted"];
const LOCATION_COUNTS = ["stalls", "stallMs", "cpuMs", "longestMs", "waited", "late"];
const DROPPED_COUNTS = ["stalls", "stallMs", "cpuMs"];

// Past the slack, only the locations with the most stall time stay.
function trim(tally, paths, room) {
  if (paths.size <= kept + room) return;
  const least = [...paths].sort(([, a], [, b]) => a.stallMs - b.stallMs).slice(0, paths.size - kept);
  tally.dropped ??= { stalls: 0, stallMs: 0, cpuMs: 0 };
  tally.droppedLocations = (tally.droppedLocations ?? 0) + least.length;
  for (const [key, location] of least) {
    paths.delete(key);
    for (const name of DROPPED_COUNTS) tally.dropped[name] += location[name];
  }
}

const QUOTE = 34, BACKSLASH = 92, OPEN_LIST = 91, CLOSE_LIST = 93, OPEN = 123, CLOSE = 125;
// The most of the file one string may hold, so a damaged file cannot ask for
// one that finds no gap. A location is about 2 KB, and the outline of a tally
// of 25,000 locations under 100 KB.
const PIECE_MAX = 2 ** 20;

// Reads {"versions":[{...,"locations":[{...}, ...],...}, ...]} one location at
// a time: a version's "locations" list is read so, and its other lists as outline. The outline is
// the file with {} for each location read, so one parse of it refuses every
// fault between them. Every byte compared is ASCII, which no part of a longer
// UTF-8 character equals.
function read(bytes) {
  const LIST = 4, LOCATION = 5;
  const lists = [];
  let depth = 0;
  let quoted = false;
  let inList = false;
  let from = 0;
  let outline = "";
  const piece = (to) => {
    if (outline.length + to - from > PIECE_MAX) throw new Error("too long");
    return bytes.toString("utf8", from, to);
  };
  for (let at = 0; at < bytes.length; at += 1) {
    const byte = bytes[at];
    if (quoted) {
      if (byte === BACKSLASH) at += 1;
      else if (byte === QUOTE) quoted = false;
    } else if (byte === QUOTE) quoted = true;
    else if (byte === OPEN || byte === OPEN_LIST) {
      depth += 1;
      if (depth === LIST && byte === OPEN_LIST && bytes.toString("latin1", at - 12, at) === '"locations":') {
        inList = true;
        // over takes what leaves the version while it is read.
        lists.push({ count: 0, over: {}, paths: new Map() });
      } else if (depth === LOCATION && inList) {
        outline += piece(at);
        from = at;
      }
    } else if (byte === CLOSE || byte === CLOSE_LIST) {
      if (depth === LOCATION && inList) {
        const list = lists.at(-1);
        const location = JSON.parse(piece(at + 1));
        if (!Array.isArray(location.frames) || !counts(location, LOCATION_COUNTS)) throw new Error("not a location");
        const key = keyOf(location.frames);
        if (list.paths.has(key)) throw new Error("a location twice");
        list.paths.set(key, location);
        list.count += 1;
        trim(list.over, list.paths, slack);
        outline += "{}";
        from = at + 1;
      } else if (depth === LIST) inList = false;
      depth -= 1;
    }
  }
  const saved = JSON.parse(outline + piece(bytes.length)).versions;
  if (!Array.isArray(saved) || saved.length !== lists.length) throw new Error("not a tally");
  for (const [at, one] of saved.entries()) {
    const { count, over, paths } = lists[at];
    if (typeof one?.version !== "string" || !Array.isArray(one.locations) || !counts(one, VERSION_COUNTS))
      throw new Error("not a version");
    if (one.locations.length !== count) throw new Error("not a list of locations");
    if (one.dropped !== undefined && !counts(one.dropped, DROPPED_COUNTS)) throw new Error("not a version");
    delete one.locations;
    if (over.dropped && one.dropped)
      for (const name of DROPPED_COUNTS) one.dropped[name] += over.dropped[name];
    else if (over.dropped) one.dropped = over.dropped;
    if (over.droppedLocations)
      one.droppedLocations = (one.droppedLocations ?? 0) + over.droppedLocations;
    // Every completed stall is in one location or among the dropped, so a
    // location lost, or read again after trim let it go, shows here.
    for (const name of DROPPED_COUNTS) {
      let sum = one.dropped?.[name] ?? 0;
      for (const location of paths.values()) sum += location[name];
      if (sum !== one[name]) throw new Error("counts that do not add up");
    }
    versions.set(one.version, one);
    locations.set(one.version, paths);
  }
}
try {
  read(fs.readFileSync(path));
} catch {
  versions.clear();
  locations.clear();
}

function of(version) {
  let tally = versions.get(version);
  if (!tally) {
    tally = { version, runs: 0, runningMs: 0, stalls: 0, stallMs: 0, cpuMs: 0, interrupted: 0 };
    versions.set(version, tally);
    locations.set(version, new Map());
  }
  dirty = true;
  return tally;
}

function seen(tally, at) {
  if (!tally.firstAt || at < tally.firstAt) tally.firstAt = at;
  if (!tally.lastAt || at > tally.lastAt) tally.lastAt = at;
}

function addLocation(tally, line) {
  const paths = locations.get(tally.version);
  const key = keyOf(line.frames);
  let location = paths.get(key);
  if (!location) {
    location = {
      frames: line.frames,
      stalls: 0,
      stallMs: 0,
      cpuMs: 0,
      gcMs: 0,
      longestMs: 0,
      firstAt: line.at,
      lastAt: line.at,
      waited: 0,
      late: 0,
    };
    paths.set(key, location);
  }
  location.stalls += 1;
  location.stallMs += line.wallMs;
  location.cpuMs += line.cpuMs;
  if (typeof location.gcMs === "number") location.gcMs += line.gc?.ms ?? 0;
  location.longestMs = Math.max(location.longestMs, line.wallMs);
  seen(location, line.at);
  if (line.uncertain === "waited") location.waited += 1;
  if (line.uncertain === "late") location.late += 1;
  trim(tally, paths, slack);
}

// A stall's native sample, in the line that counts it or in one that follows.
function keepSample(tally, line) {
  if (!line.native || !line.incidentId) return;
  const one = { incidentId: line.incidentId, at: line.at, ...line.native };
  if ("wallMs" in line) one.wallMs = line.wallMs;
  const length = (stall) => stall.wallMs ?? Number.POSITIVE_INFINITY;
  tally.sampled = [...(tally.sampled ?? []).filter((kept) => kept.incidentId !== one.incidentId), one]
    .sort((a, b) => (length(a) === length(b) ? 0 : length(b) - length(a)))
    .slice(0, sampledMax);
  if (tally.example?.incidentId === line.incidentId) tally.example = line;
}

// A completed stall, or a recovered unfinished one, counts toward its own build's version.
function add(line) {
  const tally = of(line.build?.version ?? current);
  if (line.build && !tally.build) tally.build = line.build;
  if ("wallMs" in line) {
    tally.stalls += 1;
    tally.stallMs += line.wallMs;
    tally.cpuMs += line.cpuMs;
    seen(tally, line.at);
    addLocation(tally, line);
    const longest = tally.example && "wallMs" in tally.example ? tally.example : undefined;
    if (!longest || line.wallMs > longest.wallMs) tally.example = line;
  } else if (line.status === "interrupted") {
    tally.interrupted += 1;
    seen(tally, line.at);
    if (!tally.example || !("wallMs" in tally.example)) tally.example = line;
  }
  keepSample(tally, line);
}

// Once taken, a version is never summarized again.
function takeEarlier() {
  const ended = [];
  for (const [version, tally] of versions) {
    if (version === current) continue;
    const paths = locations.get(version);
    versions.delete(version);
    locations.delete(version);
    dirty = true;
    if (!tally.example) continue;
    trim(tally, paths, 0);
    const sorted = [...paths.values()].sort((a, b) => b.stallMs - a.stallMs);
    const summary = { ...tally, locations: sorted.slice(0, locationsMax) };
    const others = sorted.slice(locationsMax);
    // What the record dropped is not listed either, so it counts among the others.
    const unlisted = others.length + (tally.droppedLocations ?? 0);
    if (unlisted) {
      const sum = (name) =>
        others.reduce((total, location) => total + location[name], tally.dropped?.[name] ?? 0);
      summary.otherLocations = {
        locations: unlisted,
        stalls: sum("stalls"),
        stallMs: sum("stallMs"),
        cpuMs: sum("cpuMs"),
      };
    }
    ended.push(summary);
  }
  flush();
  return ended;
}

// The file's lines, which read as one JSON value: each location has its own.
function tallyLines() {
  const lines = ['{"versions":['];
  let after = "";
  for (const [version, counted] of versions) {
    lines.push(after + JSON.stringify(counted).slice(0, -1) + ',"locations":[');
    let comma = "";
    for (const location of locations.get(version).values()) {
      lines.push(comma + JSON.stringify(location));
      comma = ",";
    }
    lines.push("]}");
    after = ",";
  }
  lines.push("]}");
  return lines;
}

function flush() {
  if (!dirty) return;
  dirty = false;
  try {
    replaceRecord(path, tallyLines());
  } catch {}
}

parentPort.on("message", (message) => {
  if (message.startRun) {
    const tally = of(current);
    tally.runs += 1;
    if (build && !tally.build) tally.build = build;
  } else if (typeof message.ran === "number") {
    if (message.ran > 0) of(current).runningMs += message.ran;
  } else if (message.add) add(message.add);
  else if (message.sampled) keepSample(of(message.sampled.build?.version ?? current), message.sampled);
  else if (message.flush) flush();
  else if (typeof message.earlier === "number")
    parentPort.postMessage({ earlier: message.earlier, summaries: takeEarlier() });
  else if (message.stop) {
    flush();
    Atomics.store(stopped, 0, 1);
    Atomics.notify(stopped, 0);
    parentPort.close();
  }
});
`;

/**
 * The tally at `path`, kept by a thread of its own, its one writer. Each
 * call hands that thread a message and returns, so the main thread never
 * reads, counts or writes the tally; only `stop` waits, for the last
 * write. A thread that cannot start keeps nothing.
 */
export class FreezeTally {
  private readonly worker: Worker | undefined;
  private readonly stopped = new Int32Array(new SharedArrayBuffer(4));
  private ended = false;
  private asked = 0;
  private readonly answers = new Map<number, (summaries: VersionSummary[]) => void>();

  constructor(
    path: string,
    /** The installed version this run is. */
    current: string,
    build?: z.infer<typeof sourceIdentitySchema>,
  ) {
    try {
      this.worker = new Worker(TALLY_SOURCE, {
        eval: true,
        workerData: {
          path,
          current,
          build,
          stopped: this.stopped,
          kept: LOCATIONS_KEPT,
          slack: LOCATIONS_SLACK,
          sampledMax: SAMPLED_STALLS_MAX,
          locationsMax: SUMMARY_LOCATIONS_MAX,
        },
      });
    } catch {
      return;
    }
    this.worker.on("message", (message: { earlier?: unknown; summaries?: unknown }) => {
      if (typeof message.earlier !== "number") return;
      const answer = this.answers.get(message.earlier);
      this.answers.delete(message.earlier);
      if (this.answers.size === 0) this.worker?.unref();
      const summaries = z.array(summarySchema).safeParse(message.summaries);
      answer?.(summaries.success ? summaries.data : []);
    });
    const end = () => {
      this.ended = true;
      for (const answer of this.answers.values()) answer([]);
      this.answers.clear();
    };
    this.worker.on("error", end);
    this.worker.on("exit", end);
    // An ask waiting keeps the process alive until it is answered, and an
    // idle tally keeps none alive. After the listeners: adding a worker's
    // first "message" listener refs it again in Node.
    this.worker.unref();
  }

  private send(message: object): void {
    if (!this.ended) this.worker?.postMessage(message);
  }

  startRun(): void {
    this.send({ startRun: true });
  }

  ran(ms: number): void {
    if (ms > 0) this.send({ ran: ms });
  }

  /** Counts one completed or recovered unfinished stall toward its own build's version. */
  add(line: FreezeIncident): void {
    this.send({ add: line });
  }

  /** Keeps the native sample that reached a stall already added; it counts nothing again. */
  sampled(line: FreezeLine): void {
    this.send({ sampled: line });
  }

  /**
   * Takes every version but the current one out of the tally and answers
   * the ones that had a stall, each with its locations most time first, at
   * most `SUMMARY_LOCATIONS_MAX` of them.
   * Once taken, a version is never summarized again.
   */
  takeEarlier(): Promise<VersionSummary[]> {
    if (this.ended || !this.worker) return Promise.resolve([]);
    const asked = ++this.asked;
    return new Promise((resolve) => {
      this.answers.set(asked, resolve);
      if (this.answers.size === 1) this.worker?.ref();
      this.send({ earlier: asked });
    });
  }

  /** Writes the tally whole, atomically, when it changed. */
  flush(): void {
    this.send({ flush: true });
  }

  /**
   * Writes what is left, waiting at most `STOP_WAIT_MS` for that write, and
   * ends the thread: it resolves once the thread has ended, so nothing it
   * writes lands after that. A thread still writing when the wait runs out
   * is cut there, and the tally keeps its last whole write.
   */
  stop(): Promise<void> {
    const worker = this.worker;
    if (!worker) return Promise.resolve();
    if (!this.ended) {
      this.send({ stop: true });
      this.ended = true;
      Atomics.wait(this.stopped, 0, 0, STOP_WAIT_MS);
      for (const answer of this.answers.values()) answer([]);
      this.answers.clear();
    }
    return worker.terminate().then(
      () => undefined,
      () => undefined,
    );
  }
}
