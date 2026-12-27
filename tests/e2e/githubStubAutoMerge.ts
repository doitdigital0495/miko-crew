import type { StubPull } from "./githubStubTypes";

/**
 * The GitHub stand-in's auto-merge on a branch with its merge queue (`githubStub.ts` holds the queue itself),
 * with each pull request's queue and auto-merge moves.
 */
export function autoMergeStandIn({
  hostQueue,
  login,
  mergeQueue,
  pullOf,
  headOfPull,
}: {
  hostQueue: Set<number>;
  login: string;
  mergeQueue: () => boolean;
  pullOf: (number: number | undefined) => StubPull | undefined;
  headOfPull: (pull: StubPull) => string | undefined;
}) {
  /** Pull requests with auto-merge on, by the version it was turned on at, and every turn-on asked. */
  const autoMerged = new Map<number, string>();
  const autoMergeAsks: { number: number; head: string }[] = [];
  /** Each pull request's queue and auto-merge moves, oldest first, as GitHub's timeline names them. */
  type QueueMove = {
    __typename: string;
    reason?: string;
    reasonCode?: string;
    actor?: { login: string };
  };
  const queueMoves = new Map<number, (QueueMove & { createdAt: string })[]>();
  const queueMove = (number: number, move: QueueMove) =>
    queueMoves.set(number, [
      ...(queueMoves.get(number) ?? []),
      { ...move, createdAt: new Date().toISOString() },
    ]);
  /** The pull request leaves the queue and loses its auto-merge, for `reason`. */
  const leaveQueue = (number: number, reason: string, reasonCode: string, by?: string) => {
    const queued = hostQueue.delete(number);
    const armed = autoMerged.delete(number);
    if (queued) queueMove(number, { __typename: "RemovedFromMergeQueueEvent", reason });
    const actor = by ? { actor: { login: by } } : {};
    if (armed) queueMove(number, { __typename: "AutoMergeDisabledEvent", reasonCode, ...actor });
    return queued || armed;
  };

  /** Answers an auto-merge GraphQL operation, or says it is not one. */
  const answered = (
    asked: { query?: string; variables?: unknown },
    send: (status: number, json: unknown) => void,
  ): boolean => {
    const operation = /^(?:query|mutation) (\w+)/.exec(asked.query ?? "")?.[1];
    const vars = (asked.variables ?? {}) as { number?: number; id?: string; head?: string };
    const numberOfId = (id: string | undefined) => Number(/^PR_(\d+)$/.exec(id ?? "")?.[1]);
    if (operation === "QueueEntry") {
      const pull = pullOf(vars.number);
      const number = vars.number ?? -1;
      send(200, {
        data: {
          repository: {
            pullRequest: pull
              ? {
                  id: `PR_${number}`,
                  headRefOid: headOfPull(pull),
                  isMergeQueueEnabled: mergeQueue(),
                  isInMergeQueue: hostQueue.has(number),
                  autoMergeRequest: autoMerged.has(number)
                    ? { enabledAt: "2026-09-24T00:00:00Z" }
                    : null,
                }
              : null,
          },
        },
      });
      return true;
    }
    if (operation === "AutoMerge") {
      const number = numberOfId(vars.id);
      const pull = pullOf(number);
      autoMergeAsks.push({ number, head: vars.head ?? "" });
      if (!pull || !mergeQueue() || !vars.head || vars.head !== headOfPull(pull)) {
        // The stand-in's own words: GitHub's for these refusals were never read.
        send(200, {
          data: { enablePullRequestAutoMerge: null },
          errors: [{ message: "the stand-in refuses auto-merge at that version" }],
        });
        return true;
      }
      autoMerged.set(number, vars.head);
      queueMove(number, {
        __typename: "AutoMergeEnabledEvent",
        actor: { login },
      });
      // Its checks passed: GitHub adds it to the queue at once.
      hostQueue.add(number);
      queueMove(number, { __typename: "AddedToMergeQueueEvent" });
      send(200, {
        data: { enablePullRequestAutoMerge: { pullRequest: { isInMergeQueue: true } } },
      });
      return true;
    }
    if (operation === "QueuePlace") {
      const number = vars.number ?? -1;
      const pull = pullOf(number);
      send(200, {
        data: {
          viewer: { login },
          repository: {
            pullRequest: pull
              ? {
                  id: `PR_${number}`,
                  headRefOid: headOfPull(pull),
                  // Older than any move here: the stand-in dates no commit.
                  commits: {
                    nodes: [{ commit: { committedDate: "2026-01-01T00:00:00Z" } }],
                  },
                  isInMergeQueue: hostQueue.has(number),
                  autoMergeRequest: autoMerged.has(number) ? { enabledBy: { login } } : null,
                  timelineItems: { nodes: (queueMoves.get(number) ?? []).slice(-10) },
                }
              : null,
          },
        },
      });
      return true;
    }
    if (operation === "NoAutoMerge") {
      const number = numberOfId(vars.id);
      leaveQueue(number, "manual", "manually_disabled", login);
      send(200, {
        data: { disablePullRequestAutoMerge: { pullRequest: { isInMergeQueue: false } } },
      });
      return true;
    }
    return false;
  };

  return {
    answered,
    leaveQueue,
    /** The merge queue landed the pull request, which ends its auto-merge. */
    merged: (number: number) => {
      autoMerged.delete(number);
    },
    requests: () => [...autoMergeAsks],
  };
}
