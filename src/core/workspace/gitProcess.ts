import { join } from "node:path";
import { PassThrough, type Readable } from "node:stream";
import { withoutSignIns } from "@shared/forge";
import { saidPart } from "@shared/i18n/said";
import { SaidError } from "@shared/i18n/saidError";
import type { HostChildProcess, HostChildSpawner } from "../host";
import { processRoots } from "../placed/processRoots";
import { windowsJobs } from "../placed/windowsProcesses";
import { hostPlatform } from "../platform";
import { type ProgramEnd, startProgram } from "../programThread";
import type { GitChildMessage, GitFailure, GitParentMessage } from "./gitProtocol";
import {
  type GitRunOptions,
  type GitSink,
  monotonicMs,
  pastDeadline,
  startGit,
  timedOut,
} from "./gitRun";

/** A git that had not answered within the `limitMs` its caller gave it, and was stopped. */
export class GitTookTooLong extends SaidError {
  override readonly name = "GitTookTooLong";
  constructor() {
    super(saidPart("crewmateGitTookTooLong"));
  }
}

/**
 * One git process the host runs (`git.ts`) and its output: the whole of stdout, at most
 * `maxBuffer` bytes a stream. A failure carries `stdout`, `stderr`, `cmd`,
 * the exit `code`, the `signal` that ended it and `killed` once the time
 * limit stopped it, as `execFile`'s did; an abort rejects with an
 * `AbortError`.
 *
 * A run that can be stopped - a time limit or an abort signal - leads a
 * process group of its own, and a stop ends the whole group. Git starts
 * its remote helpers as its own children: `git remote-http` and the
 * `git-remote-http` under it for an http origin, `ssh` for an ssh one.
 * Stopping git alone left them running with no parent, holding the host's
 * connection until the host dropped it, two more for every stopped attempt
 * (INF-3158). A program that put itself in a session of its own, as git's
 * detached maintenance does, is not stopped. Windows has no process group
 * to signal: there a stop ends git alone, as before.
 *
 * `timeoutMs` counts on the calling thread, from the call. `limitMs` counts
 * where git runs, from its start, so time the app's own thread is held is
 * never git's (#2707); past it the run fails with `GitTookTooLong`.
 *
 * `ownGroup` asks for such a group for a run nothing here stops, so a Ctrl-C
 * in the terminal that started the app does not reach it either.
 *
 * Nothing ends such a group with the app, so `onStart` hears git's number
 * before the app does anything else, for a caller that has to end it after
 * a restart; when it throws, git is stopped and the run fails with that.
 *
 * Where the host installed a starter (`installGitStarter`), one long-lived
 * process of its own starts git (`gitStarterProcess.ts`), so no start holds
 * this thread; a run the starter says nothing can hold back (`gateFor`)
 * starts from this process. A starter lost under a run fails it as
 * interrupted (`isGitInterrupted`). Where none was ever installed, git starts
 * on the programs' thread (`programThread.ts`), unless its caller asks for
 * its number: that comes from this thread, before the app goes on.
 */
export async function runGitProcess(
  file: string,
  args: readonly string[],
  options: {
    env: NodeJS.ProcessEnv;
    maxBuffer: number;
    timeoutMs?: number;
    limitMs?: number;
    input?: string;
    signal?: AbortSignal;
    ownGroup?: boolean;
    onStart?: (pid: number) => void;
  },
): Promise<string> {
  const { env, maxBuffer, timeoutMs, limitMs, input, signal, onStart } = options;
  const cmd = [file, ...args].join(" ");
  const ownGroup =
    (options.ownGroup || Boolean(timeoutMs) || Boolean(limitMs) || signal !== undefined) &&
    hostPlatform() !== "win32";
  const run = {
    env,
    maxBuffer,
    ownGroup,
    ...(timeoutMs ? { timeoutMs } : {}),
    ...(input === undefined ? {} : { input }),
    ...(limitMs ? { limitMs } : {}),
  };
  return new Promise((resolve, fail) => {
    const reject = (caught: unknown) => fail(told(caught));
    if (signal?.aborted) {
      reject(Object.assign(abortError(signal), { cmd, stdout: "", stderr: "" }));
      return;
    }
    // Windows' starter tells no number before git starts, so a caller that
    // needs it has git started from this process there.
    if (starter && !(onStart && hostPlatform() === "win32")) {
      starter.run(file, args, run, signal, undefined, onStart).then(resolve, reject);
      return;
    }
    if (starter === undefined && !onStart) {
      runOnThread(file, args, run, signal).then(resolve, reject);
      return;
    }
    startHere(file, args, run, signal, undefined, onStart).done.then(resolve, reject);
  });
}

/**
 * A failure as the app may log, keep on a record and serve it: the command and
 * git's own words lose any sign-in in an address they name, and a git its
 * `limitMs` stopped, which crosses from the starter as data, is named again.
 */
function told(caught: unknown): Error {
  const error = caught as Error & {
    cmd?: string;
    stdout?: string;
    stderr?: string;
    spawnargs?: string[];
    late?: true;
  };
  const words = {
    ...(error.cmd === undefined ? {} : { cmd: withoutSignIns(error.cmd) }),
    ...(error.stderr === undefined ? {} : { stderr: withoutSignIns(error.stderr) }),
  };
  if (error.late) return Object.assign(new GitTookTooLong(), { stdout: error.stdout }, words);
  error.message = withoutSignIns(error.message);
  if (error.stack) error.stack = withoutSignIns(error.stack);
  if (error.spawnargs) error.spawnargs = error.spawnargs.map(withoutSignIns);
  return Object.assign(error, words);
}

/** A run on the programs' thread, which says itself what it runs (`programsRunning`). */
async function runOnThread(
  file: string,
  args: readonly string[],
  { timeoutMs, ...program }: GitRunOptions,
  signal: AbortSignal | undefined,
): Promise<string> {
  const cmd = [file, ...args].join(" ");
  const run = startProgram({ file, args, ...program });
  let asked = false;
  let why: Error | undefined;
  const stop = (reason?: Error): void => {
    if (asked) return;
    asked = true;
    why = reason;
    run.stop();
  };
  const timer = timeoutMs ? setTimeout(() => stop(), timeoutMs) : undefined;
  const onAbort = () => stop(signal && abortError(signal));
  signal?.addEventListener("abort", onAbort, { once: true });
  const end = await run.ended;
  if (timer) clearTimeout(timer);
  signal?.removeEventListener("abort", onAbort);
  const failure = gitError(cmd, end, why);
  if (failure) throw failure;
  return end.stdout;
}

/**
 * The failure an end stands for, or undefined for a git that did its work; `why` is the reason it was stopped, which a time limit has none of.
 * Failures are logged, kept on records and served, so the command and git's own words lose any
 * sign-in in an address they name.
 */
function gitError(ran: string, end: ProgramEnd, why: Error | undefined): Error | undefined {
  const { stdout, code, signal, stopped, late, over } = end;
  let error = end.error;
  if (over)
    error = Object.assign(new RangeError(`${over} maxBuffer length exceeded`), {
      code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER",
    });
  else if (late) error = new GitTookTooLong();
  else if (stopped) error ??= why;
  if (!error && code === 0 && signal === null) return undefined;
  const cmd = withoutSignIns(ran);
  const stderr = withoutSignIns(end.stderr);
  error ??= Object.assign(new Error(`Command failed: ${cmd}\n${stderr}`), {
    code,
    killed: stopped,
    signal,
  });
  return Object.assign(error, { cmd, stdout, stderr });
}

/** A run started from this process. */
function startHere(
  file: string,
  args: readonly string[],
  options: GitRunOptions,
  signal: AbortSignal | undefined,
  sink?: GitSink,
  onStart?: (pid: number) => void,
): { done: Promise<string>; stop: () => void } {
  const git = startGit(file, args, options, sink);
  // The app's own work, so nothing ends it as a command macOS holds (`readOnlyShown`).
  const unmark = git.pid === undefined ? undefined : processRoots.addOwnWork(git.pid);
  if (git.pid !== undefined) {
    try {
      onStart?.(git.pid);
    } catch (caught) {
      git.stop(caught instanceof Error ? caught : new Error(String(caught)));
    }
  }
  const onAbort = () => git.stop(signal ? abortError(signal) : undefined);
  signal?.addEventListener("abort", onAbort, { once: true });
  const done = git.done.finally(() => {
    unmark?.();
    signal?.removeEventListener("abort", onAbort);
  });
  return { done, stop: git.stop };
}

/** Git's stdout as it arrives, and how the run ended. */
export type GitStream = {
  stream: Readable;
  /** Rejects as `runGitProcess` does; settled before `stream` ends. */
  done: Promise<void>;
  stop: () => void;
};

/**
 * `runGitProcess` for output too large to hold: nothing of stdout is kept,
 * and git is read only as fast as `stream` is.
 */
export function streamGitProcess(
  file: string,
  args: readonly string[],
  options: { env: NodeJS.ProcessEnv; cwd?: string },
): GitStream {
  const stream = new PassThrough();
  const sink: GitSink = (chunk, more) => {
    if (stream.destroyed) return;
    if (stream.write(chunk)) more();
    else stream.once("drain", more);
  };
  const run = {
    ...options,
    maxBuffer: 16 * 1024 * 1024,
    ownGroup: false,
  };
  const abort = new AbortController();
  let done: Promise<string>;
  let stop: () => void;
  if (starter) {
    done = starter.run(file, args, run, abort.signal, sink);
    stop = () => abort.abort();
  } else {
    ({ done, stop } = startHere(file, args, run, undefined, sink));
  }
  const ended = done.then(
    () => {},
    (caught) => {
      throw told(caught);
    },
  );
  // The end of the stream is a later turn, so a reader hears a failure first.
  ended.finally(() => stream.end()).catch(() => {});
  return { stream, done: ended, stop: () => stop() };
}

/** Where this build keeps the program that holds each git back: beside the load supervisor. */
export function gitGateLocation(app: {
  packaged: boolean;
  appDir: string;
  resourcesDir: string;
}): string {
  const folder = app.packaged ? app.resourcesDir : join(app.appDir, "vendor");
  return join(folder, "load-bin", "infinitary-git-gate");
}

/**
 * Hands every later start to a process `spawner` makes, started with the
 * first of them and again with the first after it ends; `undefined` starts
 * git from this process. `gate` is the program it holds each git back with
 * on a Mac and Linux (`gitGateLocation`).
 */
export function installGitStarter(spawner: HostChildSpawner | undefined, gate?: string): void {
  starter?.close();
  starter = spawner ? new GitStarter(spawner, gate) : null;
}

/** Null once a host asked for git from this process; undefined while none has asked. */
let starter: GitStarter | null | undefined;

/**
 * Whether the starter was lost under this run. Git may or may not have acted,
 * so the failure says nothing about the repository or the project's host.
 */
export function isGitInterrupted(caught: unknown): boolean {
  return (caught as { interrupted?: unknown } | undefined)?.interrupted === true;
}

/**
 * How long past a run's time limit, or its abort, the starter has to answer
 * before it is taken to be stuck: it stops git itself at the limit.
 */
export const STARTER_GRACE_MS = 5_000;

type Pending = {
  cmd: string;
  signal: AbortSignal | undefined;
  pid: number | undefined;
  /** Hears git's number while it is still held back. */
  onStart: ((pid: number) => void) | undefined;
  /** Marks git, once its number is known, as the app's own work until the run is released. */
  ownWork: (pid: number) => void;
  deadline?: number;
  sink: GitSink | undefined;
  /** Whether the starter was told to start it: before that, no git ran. */
  sent: boolean;
  /** Starts the clock of `limitMs` as it is told to, so a wait for the starter is never git's (#2707). */
  limitFromGo: () => void;
  /** Starts it from this process instead, nothing being able to hold it back. */
  here: () => void;
  /** Set when this run's own time limit is what found the starter stuck. */
  overdue: boolean;
  /**
   * Fails the run now and tells the starter to drop it, which it has the grace
   * to answer as for an abort: until then the run and its clocks stay.
   */
  refuse: (error: Error) => void;
  /** Stops listening for the abort and clears the run's clocks. */
  release: () => void;
  resolve: (stdout: string) => void;
  reject: (error: Error) => void;
};

/** One starter process and the runs it holds; a later process shares none of them. */
type Child = {
  process: HostChildProcess;
  runs: Map<number, Pending>;
  /** On Windows, the job the process leads. */
  job?: { pid: number; started: string };
};

class GitStarter {
  private child: Child | undefined;
  private nextId = 0;

  constructor(
    private readonly spawner: HostChildSpawner,
    private readonly gate: string | undefined,
  ) {}

  run(
    file: string,
    args: readonly string[],
    options: GitRunOptions,
    signal: AbortSignal | undefined,
    sink?: GitSink,
    onStart?: (pid: number) => void,
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      const cmd = [file, ...args].join(" ");
      const submitted = monotonicMs();
      let child: Child;
      try {
        this.child ??= this.spawn();
        child = this.child;
      } catch (error) {
        const why = error instanceof Error ? error.message : String(error);
        // i18n-exempt: an error's detail, beside git's own words
        const detail = `The process that starts git could not be started (${why}); no git ran.`;
        reject(interrupted({ cmd, signal, overdue: false, sent: false }, detail));
        return;
      }
      const id = ++this.nextId;
      const send = (message: GitParentMessage) => child.process.postMessage(message);
      const deadline = options.timeoutMs ? { deadline: submitted + options.timeoutMs } : {};
      const clocks: NodeJS.Timeout[] = [];
      let unmark: (() => void) | undefined;
      const answerBy = (ms: number, overdue: boolean) =>
        clocks.push(setTimeout(() => this.stuck(child, id, overdue), ms));
      const onAbort = () => {
        send({ type: "abort", id });
        answerBy(STARTER_GRACE_MS, false);
      };
      send({
        type: "run",
        id,
        file,
        args,
        streamed: sink !== undefined,
        ...options,
        // A copy: Electron refuses to send `process.env` itself, which a caller may pass.
        env: { ...options.env },
        ...deadline,
        ...(this.gate && hostPlatform() !== "win32" ? { gate: this.gate } : {}),
      });
      child.runs.set(id, {
        cmd,
        ...deadline,
        sent: false,
        limitFromGo: () => {
          // This thread may have been held past the limit: an answer already sent is heard first.
          if (options.limitMs)
            clocks.push(
              setTimeout(
                () => setImmediate(() => this.stuck(child, id, true)),
                options.limitMs + STARTER_GRACE_MS,
              ),
            );
        },
        here: () => {
          const failed = { cmd, stdout: "", stderr: "" };
          if (signal?.aborted) {
            reject(Object.assign(abortError(signal), failed));
            return;
          }
          if (pastDeadline(deadline)) {
            reject(timedOut(cmd));
            return;
          }
          // The one time limit runs from submission, the wait for the starter included.
          const rest = { ...options, ...deadline };
          // Inside a promise, so a start that throws fails this run.
          new Promise<string>((done) =>
            done(startHere(file, args, rest, signal, sink, onStart).done),
          ).then(resolve, reject);
        },
        signal,
        pid: undefined,
        onStart,
        ownWork: (pid) => {
          unmark = processRoots.addOwnWork(pid);
        },
        sink,
        overdue: false,
        refuse: (error) => {
          reject(error);
          onAbort();
        },
        release: () => {
          unmark?.();
          signal?.removeEventListener("abort", onAbort);
          for (const clock of clocks) clearTimeout(clock);
        },
        resolve,
        reject,
      });
      signal?.addEventListener("abort", onAbort, { once: true });
      if (options.timeoutMs) answerBy(options.timeoutMs + STARTER_GRACE_MS, true);
    });
  }

  close(): void {
    this.child?.process.kill();
  }

  private spawn(): Child {
    const child: Child = { process: this.spawner.spawn(), runs: new Map() };
    child.process.onMessage((message) => this.answer(child, message as GitChildMessage));
    child.process.onExit(() => this.ended(child));
    return child;
  }

  private answer(child: Child, message: GitChildMessage): void {
    const run = child.runs.get(message.id);
    if (!run) return;
    if (message.type === "started") {
      run.pid = message.pid;
      if (message.pid !== undefined) run.ownWork(message.pid);
      if (!this.own(child)) {
        // i18n-exempt: an error's detail, beside git's own words
        run.refuse(
          interrupted(run, "The process that starts git could not be put in a job; no git ran."),
        );
        return;
      }
      if (pastDeadline(run)) {
        run.refuse(timedOut(run.cmd));
        return;
      }
      if (run.onStart && message.pid !== undefined) {
        try {
          run.onStart(message.pid);
        } catch (caught) {
          run.refuse(caught instanceof Error ? caught : new Error(String(caught)));
          return;
        }
      }
      run.sent = true;
      run.limitFromGo();
      child.process.postMessage({ type: "go", id: message.id } satisfies GitParentMessage);
      return;
    }
    if (message.type === "ungated") {
      child.runs.delete(message.id);
      run.release();
      run.here();
      return;
    }
    if (message.type === "chunk") {
      run.sink?.(Buffer.from(message.chunk), () =>
        child.process.postMessage({ type: "more", id: message.id } satisfies GitParentMessage),
      );
      return;
    }
    child.runs.delete(message.id);
    run.release();
    if (message.type === "done") run.resolve(message.stdout);
    else if (message.aborted && run.signal)
      run.reject(Object.assign(abortError(run.signal), message.error.fields));
    else run.reject(errorOf(message.error));
  }

  /**
   * Windows: every program a process in a job starts is in the job too, so
   * the starter leads one before it is told to start a git. False where the
   * job could not be made, and then none starts.
   */
  private own(child: Child): boolean {
    if (child.job || hostPlatform() !== "win32") return true;
    const { pid } = child.process;
    const started = pid === undefined ? undefined : windowsJobs.lead(pid);
    if (pid === undefined || !started) return false;
    child.job = { pid, started };
    return true;
  }

  /**
   * A stuck process may hear no polite request, so it is killed, and its runs
   * are settled now: its exit is not waited for.
   */
  private stuck(child: Child, id: number, overdue: boolean): void {
    const run = child.runs.get(id);
    if (!run) return;
    run.overdue ||= overdue;
    if (this.child === child) this.child = undefined;
    const { pid } = child.process;
    try {
      if (pid === undefined) child.process.kill();
      else process.kill(pid, "SIGKILL");
    } catch {
      // ESRCH: it has ended, and its exit is on the way.
    }
    this.ended(child);
  }

  /**
   * A run in flight fails and is never started again, since git may already
   * have acted. Its git outlived the process that could stop it, so it is
   * ended here, before the failure is told: by its process group, or on
   * Windows by the job.
   */
  private ended(child: Child): void {
    if (this.child === child) this.child = undefined;
    const runs = [...child.runs.values()];
    child.runs.clear();
    // Only with a run in flight, so git's own detached upkeep outlives an idle end.
    if (runs.length > 0 && child.job) windowsJobs.end(child.job.pid, child.job.started);
    for (const run of runs) {
      run.release();
      if (run.pid !== undefined) {
        try {
          process.kill(-run.pid, "SIGTERM");
        } catch {
          // ESRCH: it has already ended.
        }
      }
      // i18n-exempt: an error's detail, beside git's own words
      run.reject(interrupted(run, "The process running git ended."));
    }
  }
}

/**
 * The failure of a run its starter could not carry out, or an abort's where
 * one asked first. `unsent` says no git ran, so nothing was sent anywhere.
 */
function interrupted(
  run: Pick<Pending, "cmd" | "signal" | "overdue" | "sent">,
  why: string,
): Error {
  const error = run.signal?.aborted
    ? abortError(run.signal)
    : Object.assign(new Error(`Command failed: ${run.cmd}\n${why}`), {
        code: null,
        killed: run.overdue,
        signal: run.overdue ? "SIGTERM" : null,
      });
  const failed = { cmd: run.cmd, stdout: "", stderr: "", interrupted: true, unsent: !run.sent };
  return Object.assign(error, failed);
}

function errorOf({ name, message, fields }: GitFailure): Error {
  const kinds: Record<string, ErrorConstructor> = { RangeError, TypeError };
  const Kind = kinds[name] ?? Error;
  return Object.assign(new Kind(message), fields);
}

function abortError(signal: AbortSignal): Error {
  return Object.assign(new Error("The operation was aborted", { cause: signal.reason }), {
    name: "AbortError",
    code: "ABORT_ERR",
  });
}
