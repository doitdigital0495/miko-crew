import { join } from "node:path";
import { getHeapStatistics } from "node:v8";
import { startConnection } from "../../src/core/connection/connection";
import { changeLists } from "../../src/core/connection/contractChanges";
import { claimLink, dialHome } from "../../src/core/devices/dial";
import { DevicePairing } from "../../src/core/devices/pairing";
import type { CoreDispatch } from "../../src/core/dispatcher";
import { CoreEventBus } from "../../src/core/events";
import { crewmateSessionSpec } from "../../src/core/orchestrator/crewSession";
import { appPathsFor } from "../../src/core/paths";
import { PI_CONTROL_PROFILE } from "../../src/core/pi/controlProfile";
import { PlacedSessions } from "../../src/core/placed/placedSessions";
import { WorkDevices } from "../../src/core/placed/workDevices";
import { openInMemoryDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { ownChannel, SPELLINGS } from "../../src/shared/codeNames";
import { HOME_CAPABILITIES, PROTOCOL_VERSION } from "../../src/shared/ipc";
import { computerSelectors } from "./accountSelectors";
import { claimedPort } from "./claimedPort";
import { fakeBinding } from "./fakeSession";
import { liveHeap, liveHeapNow } from "./liveHeap";

/**
 * Entry the returning computer's memory check bundles and runs inside
 * Electron as Node: a home over its real connection, pairing and
 * `PlacedSessions`, holding `TASKS` conversations of one computer that runs
 * work, on a heap already `HELD_BYTES` full. The computer quits, comes back
 * holding none of them, and is asked to open each again. Prints as JSON the
 * tasks it was asked for, in order, what the heap held at its fullest
 * reading above what it held before the return, how often the skills were
 * sent to it after the return and the longest open order it then got. Its
 * second argument is the contract changes that computer lists beside
 * `app-tool-commands`, comma-separated; with none it takes the skills in every open.
 *
 * The computer here reads each order's first bytes only, as they arrived:
 * parsed, an order would sit on this same heap.
 */
const TASKS = 90;
/** What the app's heap still held after full collections at the crash (INA-772). */
const HELD_BYTES = 1_537 * 1024 * 1024;
/** One order's length there, in characters, nearly all of it the runbook skills'. */
const ORDER_CHARACTERS = 9_320_000;
/** Under the size where V8 keeps a string outside its heap. */
const HELD_PIECE = 512 * 1024;

const [dir, changes = ""] = process.argv.slice(2);
if (!dir) throw new Error("Name a scratch folder.");
const say = (line: string) => process.stderr.write(`${line}\n`);

const MODEL = { provider: "openai-codex", id: "gpt-5.5" };
const ids = Array.from({ length: TASKS }, (_, index) => `task-${index + 1}`);
// One character outside Latin-1 makes V8 keep the whole order at two bytes a character.
const skill = `→ ${"Sort the shelf. ".repeat(ORDER_CHARACTERS / 16)}`;

const pairing = new DevicePairing({
  dir: join(dir, "devices"),
  onProblem: say,
  joinsFromAnotherMac: true,
});
const port = await claimedPort();
const connection = startConnection({
  dispatch: (async (channel) => {
    if (channel !== "miko:app:healthcheck") throw new Error(`Rejected ${channel}`);
    return {
      ok: true,
      version: "9.9.9",
      platform: "test-os",
      protocolVersion: PROTOCOL_VERSION,
      capabilities: [...HOME_CAPABILITIES],
    };
  }) as CoreDispatch,
  events: new CoreEventBus(),
  devices: pairing,
  port,
});
const paths = appPathsFor(join(dir, "home"));
const tasks = new TaskService({ db: openInMemoryDatabase(), now: Date.now });
const devices = new WorkDevices();
const selectors = computerSelectors(() => null);
const placed = new PlacedSessions({
  selectors: () => selectors,
  tasks,
  paths,
  devices,
  profiles: { pi: PI_CONTROL_PROFILE },
  deviceName: () => "Work computer",
  projectName: () => undefined,
  broadcastEvent: () => {},
  now: Date.now,
  log: say,
});
const reopened = new Set<string>();
let allReopened = () => {};
placed.serve({
  adopt: async () => {
    throw new Error("Every conversation is held here already.");
  },
  caughtUp: () => {},
  settled: () => {},
  jobExit: () => {},
  reopened: (task) => {
    reopened.add(task);
    if (reopened.size === TASKS) allReopened();
  },
});
devices.attach(connection);
const { link } = pairing.invite({ kind: "work", at: `127.0.0.1:${port}` });
await connection.settled();
const grant = await claimLink(link, {
  kind: "work",
  name: "Work computer",
  user: { name: "builder", uid: 502 },
});
for (const id of ids)
  seedTask(tasks, {
    id,
    title: `Sort ${id}`,
    status: "idle",
    deviceId: grant.deviceId,
    sessionFile: `/there/${id}.jsonl`,
    model: MODEL,
  });

/** The computer's side of one stay in reach, holding the conversations open or none of them. */
async function arrive(
  holds: boolean,
  onOpen: (task: string, bytes: number) => void = () => {},
  onSkills: () => void = () => {},
) {
  const socket = await dialHome(grant);
  socket.on("message", (raw: Buffer) => {
    const head = raw.subarray(0, 512).toString("latin1");
    if (!head.startsWith('{"t":"invoke"')) return;
    const [, id, spelled = ""] = /"id":(\d+),"channel":"([^"]+)"/.exec(head) ?? [];
    const answer = (value: unknown) =>
      socket.send(JSON.stringify({ t: "result", id: Number(id), ok: true, value }));
    const channel = ownChannel(spelled);
    if (channel === "miko:session:release-update") answer({ stopped: [], withdrawn: [] });
    else if (channel === "miko:session:skills") {
      onSkills();
      answer({ ok: true });
    } else if (channel === "miko:session:roster")
      answer({
        tasksDir: "/there/tasks",
        worktreesDir: "/there/worktrees",
        browsers: false,
        taskCommands: true,
        tasks: ids.map((task) => ({
          task,
          open: holds,
          closed: false,
          seq: 0,
          workingCopy: true,
        })),
      });
    else if (channel === "miko:session:open") {
      const task = /"task":"([^"]+)"/.exec(head)?.[1] ?? "";
      onOpen(task, raw.length);
      answer({
        state: {
          sessionId: `there-${task}`,
          backend: "pi",
          model: MODEL,
          controlProfile: PI_CONTROL_PROFILE,
          streaming: false,
          resume: `/there/${task}.jsonl`,
        },
      });
    } else say(`Unanswered: ${channel}`);
  });
  await new Promise<void>((resolve, reject) => {
    socket.once("open", () => resolve());
    socket.once("error", reject);
  });
  socket.send(
    JSON.stringify({
      t: "hello",
      protocolVersion: PROTOCOL_VERSION,
      spellings: SPELLINGS,
      ...changeLists(["app-tool-commands", ...changes.split(",").filter(Boolean)]),
    }),
  );
  return socket;
}

const until = async (what: () => boolean) => {
  while (!what()) await new Promise((resolve) => setTimeout(resolve, 5));
};

const first = await arrive(true);
await until(() => placed.ready(grant.deviceId, ids[0] as string));
const factory = placed.factories(grant.deviceId)?.pi;
if (!factory) throw new Error("No Pi factory for that computer.");
// One object for every task, as the home's runbooks serve it (`CrewSkills`).
const runbookSkills = [{ name: "runbooks", files: { "SKILL.md": skill } }];
for (const taskId of ids)
  await factory.open({
    ...crewmateSessionSpec(
      paths,
      { taskId, machineId: grant.deviceId, cwd: `/there/${taskId}`, model: MODEL },
      fakeBinding(),
    ),
    runbookSkills,
  });

const pieces: string[] = [];
const already = await liveHeap();
for (let held = already; held < HELD_BYTES; held += HELD_PIECE)
  pieces.push(Buffer.alloc(HELD_PIECE, 97).toString("latin1"));
const before = await liveHeap();

first.close();
await until(() => !devices.inReach(grant.deviceId));
const asked: string[] = [];
let fullest = 0;
const every = new Promise<void>((resolve) => {
  allReopened = resolve;
});
let skillSends = 0;
let longestOpen = 0;
await arrive(
  false,
  (task, bytes) => {
    asked.push(task);
    longestOpen = Math.max(longestOpen, bytes);
    // Reading takes a full collection of the whole heap, so a few of the returns are read.
    if (asked.length % 15 === 1) fullest = Math.max(fullest, liveHeapNow());
  },
  () => {
    skillSends += 1;
  },
);
await every;

process.stdout.write(
  `${JSON.stringify({
    electron: process.versions.electron ?? null,
    asked,
    reopened: reopened.size,
    pieces: pieces.length,
    beforeMb: Math.round(before / 1024 / 1024),
    grewMb: Math.round((fullest - before) / 1024 / 1024),
    limitMb: Math.round(getHeapStatistics().heap_size_limit / 1024 / 1024),
    skillSends,
    longestOpen,
  })}\n`,
);
process.exit(0);
