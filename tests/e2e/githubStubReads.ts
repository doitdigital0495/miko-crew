import type { StubCheckRun } from "./githubStubTypes";

/** Whether a GraphQL request only asks: its operation is a query, named or not. Anything unread counts as a write. */
export function isGraphqlRead(body: string): boolean {
  try {
    const { query } = JSON.parse(body) as { query?: unknown };
    return (
      typeof query === "string" && /^\s*(?:query\b|\{)/.test(query) && !/\bmutation\b/.test(query)
    );
  } catch {
    return false;
  }
}

/**
 * A workflow run's status from its check runs, as GitHub reads one: finished
 * once every check run is, in progress once a machine runs one, and otherwise
 * what its check runs say - `pending` for a run a concurrency group holds,
 * `queued` for one waiting for a machine.
 */
export function runStatus(checks: readonly StubCheckRun[]): string {
  if (checks.every((check) => check.status === "completed")) return "completed";
  if (checks.some((check) => check.status === "in_progress")) return "in_progress";
  return checks.find((check) => check.status !== "completed")?.status ?? "in_progress";
}
