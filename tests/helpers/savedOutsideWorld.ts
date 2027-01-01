import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { GOOGLE_DATA_KEPT, NOTICE_ACCEPTED } from "@shared/integrations";
import { fencedSpans } from "@shared/outsideData";
import { outsideDataDeletedNote } from "@shared/savedOutsideData";
import { X_CONTENT, X_DATA_FENCE, X_DATA_KEPT_DAYS } from "@shared/x";
import {
  googleIntegration,
  googleSetup,
  IntegrationSettingsStore,
  IntegrationsService,
  OutsideReads,
  SavedOutsideData,
} from "../../src/core/integrations";
import { homeOutsidePlaces } from "../../src/core/integrations/homeOutsidePlaces";
import type {
  OutsideDue,
  OutsideLater,
  PlacedOutsideVisit,
} from "../../src/core/integrations/savedOutsideData";
import type { RunningOutput } from "../../src/core/jobs/jobManager";
import { Scheduler } from "../../src/core/orchestrator/scheduler";
import { appPathsFor, crewmateSessionsDir, crewmateTempDir } from "../../src/core/paths";
import { openInMemoryDatabase } from "../../src/core/storage/db";
import { FIRSTMATE_RECIPIENT, InboxStore } from "../../src/core/storage/inboxStore";
import { ScheduleStore } from "../../src/core/storage/scheduleStore";
import { HANDOVER_IN_DIR_NAME, handoverFileName } from "../../src/core/tasks/handoverFiles";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import {
  type GoogleStandIn,
  STAND_IN_CLIENT_ID,
  STAND_IN_CLIENT_SECRET,
  startGoogleStandIn,
} from "./googleStandIn";
import { allowIntegrationReads } from "./integrationApprovals";
import { integrationKeys } from "./integrationKeys";
import { scratchDir } from "./scratchDirs";

/**
 * The home `savedOutsideData.test.ts` and `savedOutsideAttachments.test.ts` share. Tests only.
 * Each file runs `cleanup` after its own tests: a hook registered here would reach one file per worker.
 */

/** An agent's reason, which every call to Google carries (docs/integrations.md, "The rules"). */
export const CALL_REASON = "Find the invoice the captain asked about.";

export const DAY = 24 * 60 * 60 * 1000;
export const NOTE = outsideDataDeletedNote(GOOGLE_DATA_KEPT.what);
export const LENA = {
  from: "Lena Ortiz <lena@ortiz-studio.com>",
  subject: "Invoice 2214 for the October shoot",
  text: "Hi Ada,\n\nThe invoice for the October shoot is attached. Payment is due by Nov 4.\n\nThanks,\nLena",
};
export const SESSION = "b0cd136b-1ae0-4fc3-b4e1-3c8a17807411";

export const cleanup: (() => void | Promise<void>)[] = [];

export async function world(options: { logins?: number; settledBefore?: true } = {}) {
  const google: GoogleStandIn = await startGoogleStandIn();
  cleanup.push(() => google.close());
  const root = scratchDir("fm-outside-");
  const paths = appPathsFor(join(root, "userData"));
  const claudeConfigDir = join(root, "claude");
  // Each Claude account the app signed in keeps a login folder of its own (docs/claude-client.md).
  const claudeConfigDirs = [
    claudeConfigDir,
    ...Array.from({ length: (options.logins ?? 1) - 1 }, (_, n) =>
      join(root, `.claude-infinitary-${n + 1}`),
    ),
  ];
  const firstmateClaudeSessions: string[] = [];
  /** The Pi session file the first mate's seat resumes from, once a test names one. */
  const firstmate: { sessionFile?: string } = {};
  const logged: string[] = [];
  /** What commands running now have printed, and the file each writes (`JobManager.runningOutputs`). */
  const running: RunningOutput[] = [];
  /** How many times a pass asked where the Claude client's files are, to list them. */
  const listings = { count: 0 };
  const db = openInMemoryDatabase();
  cleanup.push(() => {
    db.close();
  });
  const tasks = new TaskService({ db, strict: true });
  const piWork = join(root, "worktrees", "task-1");
  const claudeWork = join(root, "worktrees", "task-2");
  seedTask(tasks, { id: "task-1", title: "Answer Lena", status: "idle", worktreeDir: piWork });
  seedTask(tasks, {
    id: "task-2",
    title: "File the invoice",
    status: "idle",
    worktreeDir: claudeWork,
    sessionFile: SESSION,
  });
  const clock = { now: Date.UTC(2026, 8, 20, 16, 5) };
  // Google's clock is the app's, so mail arrives at the time the test moved to.
  google.knobs.now = () => clock.now;
  const reads = new OutsideReads(paths.integrationsDir);
  const setup = googleSetup({
    packaged: false,
    env: {
      INFINITARY_GOOGLE_CLIENT_ID: STAND_IN_CLIENT_ID,
      INFINITARY_GOOGLE_CLIENT_SECRET: STAND_IN_CLIENT_SECRET,
      INFINITARY_GOOGLE_URL: google.base,
    },
  });
  if (!setup) throw new Error("a run that names a client has a Google setup");
  const integrationSecrets = integrationKeys();
  let integrations: IntegrationsService | undefined;
  // The captain's delete a removed row starts, wired once it exists as the app wires it.
  let deleteNow: ((label: string) => Promise<unknown>) | undefined;
  let deleting: Promise<unknown> | undefined;
  integrations = new IntegrationsService({
    bindings: [
      googleIntegration({
        root: paths.integrationsDir,
        keys: integrationSecrets.keys,
        ...setup,
        open: async (url) => {
          await (await fetch(url)).text();
        },
        now: () => clock.now,
        changed: () => integrations?.changed(),
      }),
    ],
    store: new IntegrationSettingsStore(paths.integrationsDir),
    reads,
    // A saved attachment lands in the task's hand-over folder, where the crew delivers it on this Mac.
    files: {
      refusal: () => undefined,
      save: async (taskId, name, bytes) => {
        const file = handoverFileName(name, createHash("sha256").update(bytes).digest("hex"));
        const folder = join(crewmateTempDir(paths, taskId), HANDOVER_IN_DIR_NAME);
        mkdirSync(folder, { recursive: true, mode: 0o700 });
        writeFileSync(join(folder, file), bytes, { mode: 0o600 });
        return { file, path: join(folder, file) };
      },
    },
    deleteOutside: (label) => {
      deleting = deleteNow?.(label);
      return deleting ?? Promise.resolve();
    },
    now: () => clock.now,
  });
  const service = integrations;
  cleanup.push(() => service.dispose());
  await service.signIn("google", NOTICE_ACCEPTED);
  // Content retention starts after the captain has allowed these reads.
  allowIntegrationReads(service);

  const store = new ScheduleStore(db);
  const inbox = new InboxStore(db);
  const scheduler = new Scheduler({
    store,
    inbox,
    notify: (wake, origin) => inbox.enqueue(FIRSTMATE_RECIPIENT, wake, undefined, origin),
    broadcastEvent: () => {},
    now: () => clock.now,
    events: {
      find: (integration, event) => service.listenable(integration, event),
      look: (integration, event, cursor, filter) =>
        service.look(integration, event, cursor, filter),
    },
  });

  // A computer that runs work, as `PlacedSessions.deleteOutside` answers for it.
  const placed: {
    calls: { task: string; files: readonly string[] }[];
    answers: PlacedOutsideVisit[];
    visit: (task: string, due: OutsideDue, files: readonly string[]) => Promise<PlacedOutsideVisit>;
  } = {
    calls: [],
    answers: [],
    visit: async (task, _due, files) => {
      placed.calls.push({ task, files });
      return placed.answers.shift() ?? "gone";
    },
  };
  // The folders tasks left on computers they moved off, as `PlacedSessions.deleteLeftOutside` answers.
  const left: {
    calls: { task: string; computer: string; files: readonly string[] }[];
    waits: Map<string, OutsideLater>;
  } = { calls: [], waits: new Map() };
  // The live conversations' owners, as the supervisor and the first mate answer.
  const busy = new Set<string>();
  /** Conversations a turn holds open now. */
  const holding = new Set<string>();
  const released: string[] = [];
  /** What a conversation writes as it lets go, such as its last turn's closing lines. */
  const lettingGo: (() => void | Promise<void>)[] = [];
  const computers = new Set([
    "875ece86-3e09-4c54-a108-15fafad9b31b",
    "2b0dc9bc-6906-445e-a6b9-684888ef2bf1",
  ]);
  const saved = new SavedOutsideData({
    paths,
    reads,
    task: (id) => tasks.get(id),
    tasks: () => tasks.list(),
    openTasks: () => tasks.liveOrClosedSinceIds(Number.POSITIVE_INFINITY),
    // X's kind beside Google's, as the MCP binding declares it, so one kind's delete can be told from another's.
    kept: () => [
      ...service.kept(),
      { label: X_DATA_FENCE, days: X_DATA_KEPT_DAYS, what: X_CONTENT },
    ],
    legacy: () => service.legacyCalls(),
    claudeConfigDirs: () => {
      listings.count += 1;
      return claudeConfigDirs;
    },
    firstmateClaudeSessions: () => firstmateClaudeSessions,
    firstmateSessionFile: () => firstmate.sessionFile,
    conversations: {
      busy: (reader) => busy.has(reader),
      release: async (reader) => {
        if (busy.has(reader) || holding.has(reader)) return false;
        await lettingGo.shift()?.();
        released.push(reader);
        return true;
      },
      held: (reader) => holding.has(reader),
    },
    // No computer runs work for this Mac, unless a test names one.
    placed: (record, due, files) => placed.visit(record.id, due, files),
    left: async (task, computer, _due, files) => {
      left.calls.push({ task, computer, files });
      return left.waits.get(computer);
    },
    computers: () => [...computers],
    places: homeOutsidePlaces({
      paths,
      outsideReads: reads,
      panelOutside: { sweep: async () => {}, deleteAll: async () => {} },
      tasks,
      scheduleStore: store,
      inbox,
      jobs: { runningOutputs: () => running },
      asksChanged: () => {},
      now: () => clock.now,
      log: (line) => logged.push(line),
    }),
    running: () => running,
    // The computers whose saved outputs the passes before this one never read.
    outputs: { computers: () => (options.settledBefore ? [""] : []), tasks: () => tasks.list() },
    now: () => clock.now,
    log: (line) => logged.push(line),
  });
  deleteNow = (label) => saved.deleteNow(label);

  const crewSaves = async (taskId: string, bytes: Buffer) => {
    const id = google.deliver({
      ...LENA,
      attachment: { name: "invoice-2214.pdf", type: "application/pdf", size: bytes.length, bytes },
    });
    const answer = await service
      .forTask(taskId)
      .call("Google", "save_attachment", { id, part: "1" }, undefined, "Check the invoice.");
    const [span] = fencedSpans(answer.text);
    const path = span ? (JSON.parse(span.words) as { path?: string }).path : undefined;
    if (!path) throw new Error(`The attachment was not saved: ${answer.text}`);
    return path;
  };

  const crewReads = async (taskId: string) => {
    const id = google.deliver(LENA);
    return (
      await service.forTask(taskId).call("Google", "read_message", { id }, undefined, CALL_REASON)
    ).text;
  };

  /** A Pi session line pair: the shell call and its result. */
  const piTurn = (
    callId: string,
    result: string,
    command = "infinitary-integrations-axi call Google read_message",
  ) =>
    [
      JSON.stringify({
        type: "message",
        id: `${callId}-a`,
        parentId: "5c8c86e7",
        timestamp: new Date(clock.now).toISOString(),
        message: {
          role: "assistant",
          content: [
            {
              type: "toolCall",
              id: callId,
              name: "bash",
              arguments: { command },
            },
          ],
        },
      }),
      JSON.stringify({
        type: "message",
        id: `${callId}-r`,
        parentId: `${callId}-a`,
        timestamp: new Date(clock.now).toISOString(),
        message: {
          role: "toolResult",
          toolCallId: callId,
          toolName: "bash",
          content: [{ type: "text", text: `exit 0\n${result}` }],
          isError: false,
        },
      }),
    ].join("\n");

  const piFile = join(
    crewmateSessionsDir(paths, "task-1"),
    "2026-09-20T16-05-00-000Z_01a09ddd.jsonl",
  );
  tasks.turns.setSessionFile("task-1", piFile);
  // Appends, as Pi's session writer adds each line: writing the file again
  // whole empties it for a moment, which a pass's read in the thread pool
  // can see as a file with nothing due.
  const append = (file: string, text: string) => {
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, `${text}\n`);
  };

  return {
    google,
    paths,
    claudeConfigDir,
    claudeConfigDirs,
    firstmateClaudeSessions,
    firstmate,
    logged,
    listings,
    root,
    claudeWork,
    tasks,
    clock,
    reads,
    service,
    scheduler,
    store,
    inbox,
    busy,
    holding,
    released,
    lettingGo,
    running,
    saved,
    /** The delete a removed row started, if one did. */
    deleting: () => deleting,
    computers,
    placed,
    left,
    crewSaves,
    crewReads,
    piTurn,
    piFile,
    append,
  };
}
