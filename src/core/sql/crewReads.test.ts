import { join } from "node:path";
import { SQL_AGENT_VIEWS } from "@shared/sql";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setup, toolsOf } from "../../../tests/helpers/firstmateHarness";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { PlacedTasks } from "../helper/placedTasks";
import { toolCallbacks } from "../helper/toolCallbacks";
import { SQL_TOOL } from "../pi/sqlTool";
import { TASKS_QUERY_TOOL, TASKS_QUERY_TOOL_DESCRIPTION } from "../pi/taskTools";
import { type AppDatabase, openDatabase } from "../storage/db";
import { agentHeldMark } from "../storage/views";
import { seedTask } from "../tasks/seedTask";
import type { TaskQueryInput } from "../tasks/taskQuery";
import { TaskService } from "../tasks/taskService";
import { AgentSql } from "./agentSql";
import { SqlEngine } from "./sqlEngine";

/**
 * Miko Crew's hold on upstream's wider crewmate reads (`@shared/crewReads`):
 * a crewmate queries no view holding what the person wrote or pressed, is told
 * of none, and a computer that runs work offers it no conversation read. The
 * first mate keeps every agent view.
 */
const HELD = ["v_cards_v1", "v_card_answers_v1", "v_card_threads_v1", "v_captain_messages_v1"];

type Found = { rows: { task_id: string; match?: { in: string } }[] };

let dir: string;
let core: AppDatabase;
let agents: SqlEngine;
let sql: AgentSql;

beforeEach(() => {
  dir = scratchDir("miko-crew-crew-reads-");
  core = openDatabase(dir);
  const tasks = new TaskService({ db: core, strict: true });
  agents = new SqlEngine(join(dir, "firstmate.db"), { form: "agents" });
  sql = new AgentSql({
    service: {
      query: async (request, holds) => {
        if (!holds) throw new Error("an agents' query carries its holds");
        const answer = agents.agentQuery(request, holds());
        if (answer === "stale") throw new Error("the holds were worked out from an older record");
        return answer;
      },
    },
    holds: () => ({ held: tasks.graph.readerHeld(), mark: agentHeldMark(core) }),
  });
});

afterEach(() => {
  agents.close();
  core.close();
});

describe("what a crewmate reads of the person's words", () => {
  it.each(HELD)("refuses a crewmate %s and answers the first mate", async (view) => {
    const query = `SELECT COUNT(*) AS n FROM ${view}`;
    for (const asked of [sql.query({ query }), sql.query({ query }, "crewmate")])
      expect(await asked).toMatchObject({ refused: "sql_view_not_declared" });
    expect(await sql.query({ query }, "firstmate")).not.toHaveProperty("refused");
  });

  it("leaves a crewmate every other agent view", async () => {
    for (const view of SQL_AGENT_VIEWS.filter((name) => !HELD.includes(name)))
      expect(await sql.query({ query: `SELECT COUNT(*) AS n FROM ${view}` })).not.toHaveProperty(
        "refused",
      );
  });

  it("names none of them in a crewmate's sql help", () => {
    const served = JSON.stringify(SQL_TOOL.parameters);
    expect(served).toContain("v_tasks_v1");
    for (const view of HELD) expect(served).not.toContain(view);
  });

  it("offers no conversation read on a computer that runs work, whatever its home answers", () => {
    const tasks = new PlacedTasks(scratchDir("miko-crew-crew-reads-work-"));
    const callbacks = toolCallbacks(
      {
        task: "task-1",
        call: async () => ({ rounds: [], more: false }),
        withDeadline: (_channel, run, signal) => run(signal ?? new AbortController().signal),
        log: () => {},
      },
      tasks.ensure("task-1"),
      { tasks, homeChanges: () => ["review-window-reads"] },
    );
    expect(callbacks.onReadConversation).toBeUndefined();
  });

  // Intent: INA-807, 1 January 2027: the word search answered a crewmate the
  // person's own message, which the conversation tool and the views keep from it.
  it("finds the person's words for the first mate's search and never for a crewmate's", async () => {
    const { supervisor, tasks, db } = setup();
    for (const [id, title] of [
      ["asked", "Color audit"],
      ["reported", "Check the palette"],
      ["mine", "Fix a typo"],
    ] as const)
      seedTask(tasks, { id, title, status: "running" });
    db.prepare(
      "INSERT INTO captain_asks (id, at, text, turn_state, task_id) VALUES ('a1', 1, 'the zanzibar account stays private', 'closed', 'asked')",
    ).run();
    tasks.turns.recordReport("reported", {
      text: "The palette matches the one zanzibar uses.",
      summary: "Checked",
    });
    tasks.searchIndex?.catchUpAll();
    const ids = (answer: { rows: { task_id: string }[] }) => answer.rows.map((row) => row.task_id);
    const hooks = supervisor.toolHooks.crewmateHooks({ id: "mine" } as never, undefined as never);
    const ask = (input: TaskQueryInput) =>
      Promise.resolve(hooks.onQueryTasks?.(input)).then((answer) => answer as never as Found);
    const found = await ask({ text: "zanzibar" });
    expect(ids(found)).toEqual(["reported"]);
    expect(found.rows[0]?.match).toMatchObject({ in: "report" });
    expect(JSON.stringify(found)).not.toContain("private");
    // A later page names its own rows, so it is asked about the message's task by id.
    const page = await ask({ text: "zanzibar", ids: ["asked", "reported"] });
    expect(page.rows.map((row) => row.match?.in)).toEqual([undefined, "report"]);
    expect(tasks.select({ text: "zanzibar", limit: 10, skip: 0 }).ids).toContain("asked");
  });

  it("tells a crewmate its search reads reports, and the first mate the person's words too", () => {
    expect(TASKS_QUERY_TOOL.description).toContain("ranked by words in reports;");
    expect(TASKS_QUERY_TOOL_DESCRIPTION).toContain("answers, messages and replies");
  });

  it("hands a crewmate here neither the conversation read nor words saying it has one", async () => {
    const { agent, specs, crewSpecs } = setup();
    await agent.converse("start the color work");
    await toolsOf(specs)
      .get("spawn_crewmate")
      ?.execute("spawn_crewmate", {
        title: "Color audit",
        goal: "Audit the colors",
        user_words: "start the color work",
        shape: { kind: "fix" },
      });
    await vi.waitFor(() => expect(crewSpecs).toHaveLength(1));
    const spec = crewSpecs[0];
    const names = [...toolsOf(crewSpecs).keys()];
    expect(names).toContain("tasks");
    expect(names).not.toContain("conversation");
    const told = JSON.stringify(spec?.instructions);
    expect(told).toContain("reads the backlog");
    expect(told).not.toContain("card answers in such a window");
    expect(told).not.toContain("task-axi conversation");
  });
});
