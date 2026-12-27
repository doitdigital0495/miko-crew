import type { RecordedRun, ScheduleRecord, ScheduleStore } from "../storage/scheduleStore";
import { eventsFact } from "./automationEventItems";
import { OUTAGE_RUN_TURNS, waitedOutOutage } from "./outageRuns";
import type { SchedulerOptions } from "./scheduler";
import type { ListenedEvent } from "./schedulerEvents";
import { wakeOf } from "./scheduleWake";

/** What offering a run again asks of the `Scheduler`. */
type ReofferDoor = {
  listening: (rule: ScheduleRecord) => ListenedEvent | undefined;
  repositoryOf: (rule: ScheduleRecord) => Parameters<typeof wakeOf>[3];
};

/**
 * The runs that waited out an outage and that a turn read and did nothing
 * about (`./outageRuns.ts`), offered to the first mate again.
 */
export class OutageReoffers {
  /** Turns that read each outage run and did nothing; a restart starts the count again. */
  private readonly turnsWithoutAction = new Map<number, number>();

  constructor(
    private readonly options: Pick<SchedulerOptions, "notify" | "projectOf"> & {
      store: ScheduleStore;
    },
    private readonly door: ReofferDoor,
  ) {}

  /** Whether `run`, read by a turn that began at `at`, waited out an outage. */
  waitedOut(run: RecordedRun, at: number): boolean {
    return waitedOutOutage(
      { ...run, again: this.turnsWithoutAction.get(run.id) },
      at - run.firedAt,
    );
  }

  settled(run: number): void {
    this.turnsWithoutAction.delete(run);
  }

  /**
   * Offer a run that waited out an outage to the first mate again, on a row
   * of its own, since the turn that read it did nothing about it. False when
   * it cannot be offered (its rule is paused, a draft, edited since the run
   * or no longer listening) or has had its turns (`OUTAGE_RUN_TURNS`): it
   * then settles as handled with that turn's closing words.
   */
  offer(run: RecordedRun): boolean {
    const rule = this.options.store.get(run.scheduleId);
    const turns = (this.turnsWithoutAction.get(run.id) ?? 0) + 1;
    // A one-time rule is "completed" while its delivery waits; only a rule that is
    // gone, a draft or paused is let go.
    if (
      (rule?.state !== "enabled" && rule?.state !== "completed") ||
      rule.revision !== run.revision ||
      turns >= OUTAGE_RUN_TURNS
    )
      return false;
    const spec = rule.spec;
    const kept = run.events?.filter((item) => !item.screened);
    const found = kept?.length && spec.kind === "event" ? this.door.listening(rule) : undefined;
    if (kept?.length && spec.kind === "event" && !found) return false;
    const project = rule.projectId ? this.options.projectOf?.(rule.projectId) : undefined;
    const wake = wakeOf(
      rule,
      {
        prompt: run.prompt,
        catchUp: run.catchUp,
        missed: run.missed,
        run: run.id,
        again: turns,
        ...(run.inboxId !== null ? { after: run.inboxId } : {}),
        ...(found && kept ? { events: eventsFact(found, kept.length, spec) } : {}),
      },
      project,
      this.door.repositoryOf(rule),
    );
    const queued = this.options.notify(wake, "scheduled");
    if (typeof queued !== "number") return false;
    this.turnsWithoutAction.set(run.id, turns);
    this.options.store.rebind(run.id, queued);
    return true;
  }
}
