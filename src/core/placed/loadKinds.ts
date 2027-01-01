import { type LoadDemand, type LoadSuggestion, loadKindSchema } from "@shared/load";
import type { ClaimHold, LoadClaim as LineClaim, LoadClaims } from "./loadClaims";
import type { EndedRuns } from "./loadEnded";
import { LARGE_MEMORY_PASSING_WINDOW_MS, PASSING_WINDOW_MS } from "./loadFront";
import type { Held } from "./loadRunCalls";
import { capSuggestionBytes, resolveClaimDemand } from "./loadSuggestions";
import type { ProcessReading } from "./processResources";
import type { LoadClaim, LoadClaimAnswer } from "./taskLoad";

/** Passing window for a front run: 15 minutes when its memory ask exceeds a quarter of empty memory, else 5 minutes. */
export function passingWindowMs(memoryBytes: number, emptyMemoryBytes: number): number {
  return emptyMemoryBytes > 0 && memoryBytes > emptyMemoryBytes / 4
    ? LARGE_MEMORY_PASSING_WINDOW_MS
    : PASSING_WINDOW_MS;
}

type Asked = Pick<Held, "kind" | "askSource" | "suggestedRuns">;

/** What a claim or a suggestion by run kind asks of the line (`LoadLine`). */
export type LoadKindsDoor = {
  held: () => readonly Held[];
  claims: LoadClaims;
  unkept: EndedRuns;
  suggest: ((taskId: string, kind: string) => LoadSuggestion | undefined) | undefined;
  projectOf: ((taskId: string) => string | undefined) | undefined;
  check: () => void;
  rowsFor: (pid: number) => Promise<ProcessReading[] | null | undefined>;
  /** Absent when the sampler's table still serves the claim. */
  readAgain: (held: Held | undefined, input: LoadClaim) => Promise<void> | undefined;
  most: () => number | undefined;
  empty: () => LoadDemand | undefined;
  refused: (taskId: string, why: string) => void;
  /** Saves where a kind's ask came from on its hold. */
  keep: (id: string, asked: Asked & { kind: string }) => void;
};

/** The line's claims and suggestions by run kind (docs/heavy-runs.md). */
export class LoadKinds {
  constructor(private readonly door: LoadKindsDoor) {}

  /**
   * A claim whose ask a run kind may name: its demand is settled here, from the
   * learned suggestion or the declaration, and the line's claims (`LoadClaims`)
   * then judge it as any other. The kind and where the ask came from stay on the
   * hold, for its ended record.
   */
  async claim(taskId: string, input: LoadClaim, hold?: ClaimHold): Promise<LoadClaimAnswer> {
    const byPid = () =>
      this.door.held().find((held) => held.pid === input?.pid && held.taskId === taskId);
    // No await where nothing is read: a cancel asked right after this claim must find it waiting.
    const reading = this.door.readAgain(byPid(), input);
    if (reading) await reading;
    let resolved: ReturnType<typeof resolveClaimDemand> | undefined;
    if (input?.kind !== undefined) {
      try {
        this.door.check();
        let existing = byPid();
        // A reused process number never inherits a departed wrapper's learned reservation.
        if (existing?.kind !== undefined && !input.parent) {
          const rows = await this.door.rowsFor(input.pid);
          const row = rows?.find((row) => row.pid === input.pid);
          existing = byPid();
          if (row && existing?.started !== row.started) existing = undefined;
        }
        // A moving or closing task is refused even while its ask waits for capacity.
        if (!input.parent) this.door.claims.refuseLeaving(taskId, input.pid);
        resolved = resolveClaimDemand(
          input,
          existing,
          (kind) => this.rawSuggestFor(taskId, kind),
          this.door.most(),
        );
      } catch (error) {
        this.door.refused(taskId, (error as Error).message);
        throw error;
      }
      if (resolved.unavailable) return { state: "waiting", ahead: 0, reason: "unavailable" };
    }
    const { kind: _kind, ...claim } = input ?? {};
    const answer: LoadClaimAnswer = await this.door.claims.claim(
      taskId,
      (resolved && !resolved.unavailable
        ? { ...claim, demand: resolved.demand }
        : claim) as LineClaim,
      hold,
    );
    if (!answer.id) return answer;
    let asked: Pick<Held, "kind" | "askSource" | "suggestedRuns"> = {};
    if (resolved && !resolved.unavailable && resolved.kind !== undefined && !input.parent) {
      const { kind, askSource, suggestedRuns } = resolved;
      asked = { kind, askSource, ...(suggestedRuns === undefined ? {} : { suggestedRuns }) };
      this.door.keep(answer.id, { ...asked, kind });
    }
    const windowMs = answer.large
      ? passingWindowMs(answer.demand.memoryBytes, this.door.empty()?.memoryBytes ?? 0)
      : PASSING_WINDOW_MS;
    return {
      ...answer,
      ...asked,
      ...(answer.large && windowMs !== PASSING_WINDOW_MS
        ? { large: { ...answer.large, windowMs } }
        : {}),
    };
  }

  /** Uncapped suggestion for `(taskId, kind)`, raised by any unkept local overrun from `ended.json`. */
  private rawSuggestFor(taskId: string, kind: string): LoadSuggestion | undefined {
    const parsed = loadKindSchema.safeParse(kind);
    if (!parsed.success) return undefined;
    const raw = this.door.suggest?.(taskId, parsed.data);
    if (!raw) return undefined;
    const project = this.door.projectOf?.(taskId);
    const floor = this.door.unkept.overrunFloor(
      parsed.data,
      (endedTaskId) =>
        endedTaskId === taskId ||
        (project !== undefined && this.door.projectOf?.(endedTaskId) === project),
    );
    return {
      memoryBytes: Math.max(raw.memoryBytes, floor),
      runs: raw.runs,
    };
  }

  /** Learned memory suggestion for `(taskId, kind)`, raised by any unkept local overrun and capped to what this computer can give. */
  suggestFor(taskId: string, kind: string): (LoadSuggestion & { capped?: boolean }) | undefined {
    const raw = this.rawSuggestFor(taskId, kind);
    if (!raw) return undefined;
    const most = this.door.most();
    if (most === undefined) return undefined;
    const cappedBytes = capSuggestionBytes(raw.memoryBytes, most);
    return {
      memoryBytes: cappedBytes,
      runs: raw.runs,
      ...(cappedBytes < raw.memoryBytes ? { capped: true } : {}),
    };
  }
}
