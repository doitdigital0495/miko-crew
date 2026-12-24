import type { PanelTaskBoard } from "@infinitary/contracts";
import type { NowRow, PanelGroup } from "./rows";

/**
 * The board as the panel keeps it (INF-2105, on INF-2078's accepted plan:
 * "every row stays in the page; only the redraw and the measuring are
 * narrowed to what changed"). A full `tasks.board` snapshot can cross the
 * bridge as a new copy, giving unchanged rows new objects even when the
 * transport cannot retain them. Every memoized row would paint again. Reconciling the
 * push against the board the panel holds keeps the earlier object for each
 * task and project whose fields read the same, and the earlier board
 * itself when none moved - then nothing paints at all.
 */
export function reconcileBoard(
  current: PanelTaskBoard | null,
  next: PanelTaskBoard,
): PanelTaskBoard {
  if (!current) return next;
  const tasks = keepUnchanged(current.tasks, next.tasks);
  const projects = keepUnchanged(current.projects, next.projects);
  if (
    tasks === current.tasks &&
    projects === current.projects &&
    sameLeftOut(current.closedLeftOut, next.closedLeftOut)
  )
    return current;
  return { ...next, tasks, projects };
}

/** Whether two boards leave out as many Done rows in each project: all the panel reads of them. */
function sameLeftOut(
  current: PanelTaskBoard["closedLeftOut"],
  next: PanelTaskBoard["closedLeftOut"],
): boolean {
  if (current === next) return true;
  if (!current || !next) return false;
  const projects = Object.keys(next.done);
  return (
    projects.length === Object.keys(current.done).length &&
    projects.every((id) => current.done[id]?.length === next.done[id]?.length)
  );
}

/**
 * Keep a derived group's rows when its task objects, order and nesting did
 * not change (INF-2221). Its memoized body then keeps every row in the page
 * without rebuilding thousands of unchanged React elements on a crew write.
 */
export function reconcileRows(
  current: ReadonlyMap<PanelGroup, NowRow[]>,
  next: Map<PanelGroup, NowRow[]>,
): ReadonlyMap<PanelGroup, NowRow[]> {
  let unchanged = current.size === next.size;
  const groups = current.keys();
  for (const [group, rows] of next) {
    if (groups.next().value !== group) unchanged = false;
    const held = current.get(group);
    if (
      held?.length === rows.length &&
      rows.every(
        (row, index) =>
          row.task === held[index]?.task &&
          row.depth === held[index]?.depth &&
          row.home === held[index]?.home,
      )
    ) {
      next.set(group, held);
    } else {
      unchanged = false;
    }
  }
  return unchanged ? current : next;
}

/**
 * `next`'s rows, each replaced by `current`'s object for the same id when
 * the two read the same; `current` itself when every row kept its place.
 */
function keepUnchanged<T extends { id: string }>(current: readonly T[], next: readonly T[]): T[] {
  // Most pushes move no row, so the index by id is built only once one did.
  let earlier: Map<string, T> | undefined;
  let samePlaces = current.length === next.length;
  const kept = next.map((row, index) => {
    let was = current[index];
    if (was?.id !== row.id) {
      earlier ??= new Map(current.map((held) => [held.id, held]));
      was = earlier.get(row.id);
    }
    const keep = was !== undefined && sameValue(was, row) ? was : row;
    if (keep !== current[index]) samePlaces = false;
    return keep;
  });
  return samePlaces ? (current as T[]) : kept;
}

/**
 * Structural equality over what crosses the bridge: plain objects, arrays and primitives.
 * It walks every row the board holds on every push, so it allocates nothing: listing each
 * object's keys cost about a quarter more.
 */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, index) => sameValue(item, b[index]))
    );
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  let unmatched = 0;
  for (const key in left) {
    if (!Object.hasOwn(right, key) || !sameValue(left[key], right[key])) return false;
    unmatched -= 1;
  }
  for (const _ in right) unmatched += 1;
  return unmatched === 0;
}
