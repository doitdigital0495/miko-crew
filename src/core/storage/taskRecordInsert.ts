import type { WorkShape } from "@shared/routingPolicy";
import type { AppDatabase } from "./db";
import type { TaskOwnedShapeStore } from "./taskOwnedShapeStore";
import type { TaskGate, TaskRecord } from "./taskRecordTypes";
import type { TaskSpecificationStore } from "./taskSpecificationStore";

/**
 * A new task's own rows, written by `TaskStore.insert` in its transaction;
 * the records kept in other tables follow there. Also the column forms an
 * insert and a patch share.
 */

/**
 * The shape as the record stores it. The basis verdict is derived at every
 * read (`TaskService.graph.basisHolds`) and never stored: a stamp goes stale the
 * moment the basis answers. The relationships a shape is read with live in
 * `task_references` (INF-1296 piece 2), so they never reach the column.
 */
export function shapeJson(shape: WorkShape | null | undefined): string | null {
  if (!shape) return null;
  const {
    basis_verified: _derived,
    basis: _basis,
    branch_from: _branch,
    escalate_from: _retry,
    ...recorded
  } = shape;
  return JSON.stringify(recorded);
}

/** The app update an `at-time` hold also ends on, as its column keeps it (`TaskGate.update`). */
export function updateJson(gate: TaskGate | null | undefined): string | null {
  return gate?.update ? JSON.stringify(gate.update) : null;
}

/** Writes the task's row, on the schema this database has. */
export function insertTaskRow(
  {
    db,
    specifications,
    shapes,
  }: { db: AppDatabase; specifications: TaskSpecificationStore; shapes: TaskOwnedShapeStore },
  {
    record,
    shape,
    history,
    kept,
    delivering,
    filing,
    columns,
  }: {
    record: TaskRecord;
    /** The shape less the policy inputs kept in their own table. */
    shape: WorkShape | null | undefined;
    /** What the delivery column keeps. */
    history: object | null;
    /** The running work the row itself holds, none once it has a table of its own. */
    kept: Partial<
      Pick<
        TaskRecord,
        "sessionFile" | "accountId" | "idleSince" | "recoveryRung" | "recoveryCount" | "recoveryAt"
      >
    >;
    /** The change evidence and permissions have tables of their own. */
    delivering: boolean;
    filing: boolean;
    columns: ReadonlySet<string>;
  },
): void {
  if (specifications.exists()) {
    const values = {
      id: record.id,
      key: record.key,
      seq: record.seq,
      project_id: record.projectId,
      parent_id: record.parentId,
      kind: record.kind,
      title: record.title,
      repo_id: record.repoId,
      repo_dir: record.repoDir,
      worktree_dir: record.worktreeDir,
      branch: record.branch,
      difficulty: record.difficulty,
      gate_kind: record.gate?.kind ?? null,
      gate_ref: record.gate?.ref ?? null,
      gate_until: record.gate?.until ?? null,
      gate_reason: record.gate?.reason ?? null,
      status: record.status,
      activity: record.activity,
      closed_reason: record.closedReason,
      priority: record.priority,
      start_policy: record.startPolicy,
      workspace_state: record.workspaceState,
      outcome: record.outcome,
      outcome_summary: record.outcomeSummary,
      assignee: record.assignee,
      model: record.model,
      created_at: record.createdAt,
      updated_at: record.updatedAt,
      started_at: record.startedAt,
      closed_at: record.closedAt,
      test_path: record.testPath ?? null,
      captain_opened_at: record.captainOpenedAt ?? null,
      verdict: record.verdict ?? null,
      // The pin rides an imported task's line (INF-3127); a record from
      // before its column keeps the row unpinned.
      ...(columns.has("pinned_at") ? { pinned_at: record.pinnedAt ?? null } : {}),
      ...(columns.has("short_title") ? { short_title: record.shortTitle ?? null } : {}),
      ...(columns.has("gate_cause") ? { gate_cause: record.gate?.cause ?? null } : {}),
      ...(columns.has("gate_update_json") ? { gate_update_json: updateJson(record.gate) } : {}),
    };
    const fields = Object.keys(values);
    // i18n-exempt: SQL, never shown
    db.prepare(
      // i18n-exempt: SQL, never shown
      `INSERT INTO tasks (${fields.join(",")}) VALUES (${fields.map(() => "?").join(",")})`,
    ).run(...Object.values(values));
    specifications.revise(record.id, {
      goal: record.goal,
      prompt: record.prompt,
      intent: record.intent,
    });
    shapes.replace(record.id, shape ? JSON.parse(shapeJson(shape)!) : null);
    // i18n-exempt: SQL, never shown
    db.prepare("INSERT INTO task_record_history (task_id, delivery_json) VALUES (?, ?)").run(
      record.id,
      history ? JSON.stringify(history) : null,
    );
  } else {
    // i18n-exempt: SQL, never shown
    db.prepare(
      `INSERT INTO tasks (
           id, key, seq, project_id, parent_id, kind, title, goal, intent_json, prompt,
           repo_id, repo_dir, worktree_dir, branch, session_file, account_id, difficulty, shape_json,
           gate_kind, gate_ref, gate_until, gate_reason, status, activity, closed_reason,
           priority, start_policy, workspace_state, outcome, outcome_summary, delivery_json,
           pending_settle_json, assignee, model, created_at, updated_at, started_at, closed_at,
           idle_since, recovery_rung, recovery_count, recovery_at${filing ? ",\n           test_path, captain_opened_at, verdict" : ""}
         ) VALUES (
           ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
           ?, ?, ?, ?, ?, ?, ?, ?,
           ?, ?, ?, ?, ?, ?, ?,
           ?, ?, ?, ?, ?, ?,
           ?, ?, ?, ?, ?, ?, ?,
           ?, ?, ?, ?${filing ? ",\n           ?, ?, ?" : ""}
         )`,
    ).run(
      record.id,
      record.key,
      record.seq,
      record.projectId,
      record.parentId,
      record.kind,
      record.title,
      record.goal,
      record.intent ? JSON.stringify(record.intent) : null,
      record.prompt,
      record.repoId,
      record.repoDir,
      record.worktreeDir,
      record.branch,
      kept.sessionFile,
      kept.accountId,
      record.difficulty,
      shapeJson(shape),
      record.gate?.kind ?? null,
      record.gate?.ref ?? null,
      record.gate?.until ?? null,
      record.gate?.reason ?? null,
      record.status,
      record.activity,
      record.closedReason,
      record.priority,
      record.startPolicy,
      record.workspaceState,
      record.outcome,
      record.outcomeSummary,
      history ? JSON.stringify(history) : null,
      !delivering && record.pendingSettle ? JSON.stringify(record.pendingSettle) : null,
      record.assignee,
      record.model,
      record.createdAt,
      record.updatedAt,
      record.startedAt,
      record.closedAt,
      kept.idleSince ?? null,
      kept.recoveryRung ?? 0,
      kept.recoveryCount ?? 0,
      kept.recoveryAt ?? null,
      ...(filing
        ? [record.testPath ?? null, record.captainOpenedAt ?? null, record.verdict ?? null]
        : []),
    );
  }
}
