import type {
  PlacedSecretTakeAnswer,
  PlacedSecretUseAnswer,
  PlacedSecretUseInput,
} from "@shared/workSecrets";
import { PROCESS_BOUND_MS } from "../axi/processBound";
import { secretAllowsWhere } from "./approvalCard";
import { SecretHandoffs, type TakeAnswer } from "./handoffs";
import type { ProtectedSecrets } from "./protected";
import type { RecipientFacts } from "./recipient";
import { intentPlace, placedIntent, type UseRequesters } from "./requesters";
import {
  oneOperation,
  SECRET_REQUEST_LIFETIME_MS,
  type SecretRequests,
  type UseComputer,
  type UseReceipt,
} from "./requests";

/** What a use there reads of Secrets' protected owner (`SecretsSettings`' own). */
type Owner = { protected: ProtectedSecrets; requests: SecretRequests };

/** What `SecretsSettings` lends its uses on a computer that runs work. */
export type ElsewhereHost = {
  /** The protected owner, opened when it is not open yet. */
  ready: () => Promise<Owner | undefined>;
  now: () => number;
  /** The owner open now, without opening one. */
  owner: () => Owner | undefined;
  /** Names the asking task as a requester, so it hears how the use ends. */
  track: (owner: Owner, receipt: UseReceipt, task: string) => void;
  /**
   * Raises a waiting use's approval card, the same card as a use asked for
   * here; `revises` names an earlier ask whose card it replaces in place.
   */
  offerUse: (owner: Owner, request: string, notice?: string, revises?: string) => Promise<void>;
  /** The waiting use of this task whose card a new ask revises in place (`UseCards.revisable`). */
  revisable: (owner: Owner, request: string, task: string) => string | undefined;
  /** Which tasks asked for each use; a task that cancels leaves it. */
  requesters: UseRequesters;
};

/**
 * Uses a task on a computer that runs work asks the home for (docs/secrets.md,
 * "On a computer that runs work"), for Settings' controller (`SecretsSettings`),
 * which decides each on its own card: this keeps which computer and task own
 * each use, and hands its values there once.
 */
export class SecretUsesElsewhere {
  /** Values of approved uses whose programs run on a computer that runs work, each handed once. */
  readonly handoffs = new SecretHandoffs();
  /** The computer each such use runs on, by request: only that computer and task take or end it. */
  private readonly elsewhereOf = new Map<string, { computer: string; task: string }>();
  /**
   * Uses whose conversation there closed or restarted: only their receipt is
   * still read, by that computer and task, so a status asked there after a
   * restart answers the use's durable receipt. Process-local, as `elsewhereOf` is.
   */
  private readonly formerlyOf = new Map<string, { computer: string; task: string }>();
  /**
   * Uses the journal held as Secrets opened, all ended: a home that closed
   * while one waited or ran still answers its computer how it ended, for a
   * status or a take that computer kept asking.
   */
  private readonly endedBefore = new Map<string, { computer: string; task: string }>();
  /**
   * How often each task's conversation on a computer was gone (`placeKey`). A
   * use has no request to end until its setup returns, so one whose count
   * moved meanwhile ends then, before any card.
   */
  private readonly timesGone = new Map<string, number>();

  constructor(private readonly host: ElsewhereHost) {}

  /** Secrets opened: which of the journal's uses ran on a computer that runs work (`placedIntent`). */
  opened(restored: readonly { intent: string; receipt: UseReceipt }[]): void {
    for (const { intent, receipt } of restored) {
      const place = intentPlace(intent);
      if (place && !this.elsewhereOf.has(receipt.request))
        this.endedBefore.set(receipt.request, place);
    }
  }

  /**
   * A task's Secrets on a computer that runs work (docs/secrets.md, "On a
   * computer that runs work"): what that computer asks for its task, with
   * the facts its recipient bound there. The home decides each use with the
   * same card, saved decisions and history as one here; an approved use's
   * values go to that computer once, through `take`. The computer and task
   * are the work route's own, never the request's words.
   */
  async elsewhere(
    context: { task: string; computer: UseComputer },
    input: PlacedSecretUseInput,
  ): Promise<PlacedSecretUseAnswer> {
    const place = placeKey({ task: context.task, computer: context.computer.id });
    const goneBefore = this.timesGone.get(place);
    const owner = await this.host.ready();
    const mine = (request: string) => {
      const placed = this.elsewhereOf.get(request);
      return placed?.computer === context.computer.id && placed.task === context.task;
    };
    const receipt = (found: UseReceipt | undefined) =>
      found
        ? {
            request: found.request,
            state: found.state,
            ...exitOf(found),
            ...(found.filesRemoved !== undefined ? { filesRemoved: found.filesRemoved } : {}),
            ...(found.reason ? { reason: found.reason } : {}),
            ...(found.where ? { where: found.where } : {}),
            ...(found.failure ? { failure: { ...found.failure } } : {}),
            ...(found.libraryNotLoaded ? { libraryNotLoaded: found.libraryNotLoaded } : {}),
          }
        : null;
    switch (input.op) {
      case "find":
      case "item":
        return {
          find: owner
            ? await owner.protected.vaultSearch.find(
                input.op === "item" ? { item: input.item } : { words: input.words },
              )
            : { problem: "off" },
        };
      case "check": {
        const check = owner
          ? await owner.requests.checkElsewhere(
              context.computer,
              input.facts as RecipientFacts,
              { task: context.task },
              input.checkedAgain,
              // The command there ran no longer than this, so nobody waits for a later answer.
              AbortSignal.timeout(PROCESS_BOUND_MS),
            )
          : ({ problem: "unavailable" } as const);
        // Where no allow can be carried out, a run only the captain's card could
        // allow is refused before any card (`forOlderComputer` keeps it
        // `unavailable` for a computer that reads no `confirmation`).
        return {
          check:
            owner &&
            "decision" in check &&
            check.decision === "ask" &&
            (await secretAllowsWhere(owner.protected)) === "nowhere"
              ? { problem: "confirmation" }
              : check,
        };
      }
      case "inject": {
        if (!owner) return { receipt: { request: input.id, state: "unavailable" } };
        // The computer names the intent too, so a run there never answers one asked here.
        const intent = placedIntent(
          { task: context.task, computer: context.computer.id },
          input.id,
        );
        const handed = await owner.requests.injectElsewhere(
          intent,
          {
            id: input.id,
            reason: input.reason,
            facts: input.facts as RecipientFacts,
            ...(input.checkedAgain ? { checkedAgain: [...input.checkedAgain] } : {}),
            computer: { ...context.computer },
            hand: (request, values, authorized, launched) =>
              this.handoffs.hand(request, values, authorized, launched),
          },
          { task: context.task },
        );
        if (!this.elsewhereOf.has(handed.request))
          this.elsewhereOf.set(handed.request, {
            computer: context.computer.id,
            task: context.task,
          });
        oneOperation(mine(handed.request));
        this.host.track(owner, handed, context.task);
        if (this.timesGone.get(place) !== goneBefore) this.leave(handed.request);
        else if (handed.state === "waiting")
          await this.host.offerUse(
            owner,
            handed.request,
            undefined,
            this.host.revisable(owner, handed.request, context.task),
          );
        // A run a task or project yes or the Always allowed setting covers runs
        // in place there, so the files beside its script load (docs/secrets.md,
        // "Allow for this task", "Always allowed").
        // Only a computer marked `inPlace` is covered by one, so an older
        // computer's strict schema never meets the field.
        const described = owner.protected.describe(handed.request);
        const bySetting = described?.evaluation.allowedBy === "setting";
        const covered =
          context.computer.inPlace === true && (described?.covered !== undefined || bySetting);
        return {
          receipt: receipt(owner.requests.status(handed.request) ?? handed),
          ...(covered ? { inPlace: true as const } : {}),
          ...(bySetting
            ? { allowedBy: "setting" as const }
            : described?.covered === "project"
              ? { allowedBy: "project" as const }
              : {}),
        };
      }
      case "status": {
        const before = this.formerlyOf.get(input.request) ?? this.endedBefore.get(input.request);
        const was = before?.computer === context.computer.id && before.task === context.task;
        return {
          receipt:
            owner && (mine(input.request) || was)
              ? receipt(owner.requests.status(input.request))
              : null,
        };
      }
      case "cancel": {
        if (!owner || !mine(input.request)) return { receipt: null };
        this.host.requesters.left(input.request, context.task);
        return { receipt: receipt(await owner.requests.cancel(input.request)) };
      }
      case "ended":
        if (mine(input.request)) this.handoffs.ended(input.request, input.result);
        return { ok: true };
    }
  }

  /**
   * That computer's take of an approved use's values: once, after the home's
   * last authorization check and that use's start, or the state it reached
   * without them. It waits while the use waits for approval, at most until
   * the use's own lifetime ends. A call still waiting here once its own
   * connection is gone (`inReach`) takes nothing, even with that computer
   * back on another: its answer would reach nobody, and a use marked taken
   * never ends as uncollected. That computer asks again under the same call
   * id once it is back.
   */
  async take(
    context: { task: string; computer: UseComputer },
    request: string,
    call: string,
    inReach: () => boolean = () => true,
  ): Promise<PlacedSecretTakeAnswer> {
    const owner = await this.host.ready();
    if (!owner) return { state: "unavailable" };
    for (;;) {
      // Checked at each wake: a take its computer forgot, gone with its conversation, takes nothing.
      const placed = this.elsewhereOf.get(request);
      if (placed?.computer !== context.computer.id || placed.task !== context.task) {
        const before = placed ? undefined : this.endedBefore.get(request);
        const ended =
          before?.computer === context.computer.id && before.task === context.task
            ? owner.requests.status(request)
            : undefined;
        return { state: ended?.state ?? "unavailable" };
      }
      // The work route asks a cut-off call again under its own id: that call receives the same values.
      const given: TakeAnswer = inReach() ? this.handoffs.take(request, call) : { none: "wait" };
      if ("values" in given)
        return owner.protected.startsInPlace(request) ? { ...given, inPlace: true } : given;
      if (given.none === "taken") return { state: "taken" };
      if (given.none === "changed") return { state: "invalidated" };
      const status = owner.requests.status(request);
      if (!status) return { state: "unavailable" };
      if (status.state === "executing" && !this.handoffs.taken(request)) {
        // Started, its values not yet handed: they follow at once.
        await this.handoffs.wait(
          request,
          this.host.now() + SECRET_REQUEST_LIFETIME_MS,
          this.host.now(),
        );
        continue;
      }
      if (status.state !== "waiting") return { state: status.state };
      const expires = owner.requests.pending(request)?.expires ?? this.host.now();
      await this.handoffs.wait(request, expires, this.host.now());
    }
  }

  /**
   * The task's conversation on that computer closed for good or restarted
   * there, so nothing there follows its uses any more: a use whose values it
   * took ends unknown, one started but not taken ends unsent, one still
   * waiting is cancelled, and a take still waiting from before answers
   * unavailable instead of spending values later. A use still being set up
   * ends the same way as its setup returns.
   */
  elsewhereGone(context: { task: string; computer: string }): void {
    const place = placeKey(context);
    this.timesGone.set(place, (this.timesGone.get(place) ?? 0) + 1);
    for (const [request, placed] of [...this.elsewhereOf])
      if (placed.computer === context.computer && placed.task === context.task) this.leave(request);
  }

  /** Ends one use whose conversation there is gone, as far as it got. */
  private leave(request: string): void {
    const placed = this.elsewhereOf.get(request);
    if (!placed) return;
    this.elsewhereOf.delete(request);
    this.formerlyOf.set(request, placed);
    this.handoffs.gone(request);
    if (this.host.owner()?.requests.status(request)?.state === "waiting")
      void this.host
        .owner()
        ?.requests.cancel(request)
        .catch(() => undefined);
    this.handoffs.wake(request);
  }
}

function placeKey(place: { task: string; computer: string }): string {
  return JSON.stringify([place.task, place.computer]);
}

function exitOf(receipt: UseReceipt): { exitCode?: number } {
  return receipt.exitCode === undefined ? {} : { exitCode: receipt.exitCode };
}

/**
 * The same answer for a computer whose build reads no typed confirmation
 * refusal (`secret-use-confirmation.md`): its strict schema takes only the
 * older problems and receipt fields, and both mean nothing was asked.
 */
export function forOlderComputer(answer: PlacedSecretUseAnswer): PlacedSecretUseAnswer {
  if ("check" in answer && "problem" in answer.check && answer.check.problem === "confirmation")
    return { check: { problem: "unavailable" } };
  if ("receipt" in answer && answer.receipt?.reason) {
    const { reason: _reason, where: _where, ...receipt } = answer.receipt;
    return { receipt };
  }
  return answer;
}

/**
 * The answer for a computer that reads the typed confirmation refusal but not
 * the 1Password prompt reason (`secrets-onepassword-desktop.md`): it hears a
 * plain `unavailable`, as before.
 */
export function withoutPromptReason(answer: PlacedSecretUseAnswer): PlacedSecretUseAnswer {
  if ("receipt" in answer && answer.receipt?.reason === "onepassword-prompt") {
    const { reason: _reason, where: _where, ...receipt } = answer.receipt;
    return { receipt };
  }
  return answer;
}

/**
 * The same answer for a computer whose build lists no `secrets-vault-search`:
 * its strict schema has no word for why 1Password could not be read.
 */
export function withoutSourceReasons(answer: PlacedSecretUseAnswer): PlacedSecretUseAnswer {
  const reason = "receipt" in answer ? answer.receipt?.reason : undefined;
  if (
    "receipt" in answer &&
    answer.receipt &&
    (reason === "onepassword-gone" ||
      reason === "onepassword-limit" ||
      reason === "onepassword-unreachable")
  ) {
    const { reason: _reason, where: _where, ...receipt } = answer.receipt;
    return { receipt };
  }
  return answer;
}

/**
 * The same answer for a computer whose build lists no
 * `secret-first-run-in-place`: its strict schema has no word that the card's
 * Allow for this task starts the run where it is, which it would not.
 */
export function withoutFirstInPlace(answer: PlacedSecretUseAnswer): PlacedSecretUseAnswer {
  if (!("check" in answer) || !("firstInPlace" in answer.check)) return answer;
  const { firstInPlace: _firstInPlace, ...check } = answer.check;
  return { check };
}

/**
 * The same answer for a computer whose build lists no `secret-run-files`: its
 * strict schema has no count of removed files and no in-place pre-check.
 */
export function withoutRunFiles(answer: PlacedSecretUseAnswer): PlacedSecretUseAnswer {
  if ("check" in answer && "decision" in answer.check)
    return { check: { decision: answer.check.decision } };
  if ("receipt" in answer && answer.receipt) {
    const { filesRemoved: _filesRemoved, ...receipt } = answer.receipt;
    return { ...answer, receipt };
  }
  return answer;
}

/**
 * The same answer for a computer whose build lists `secret-always-allowed` but
 * no `secret-task-any-program`: its strict schema reads only `setting`, so a
 * run the task's allowance covers is a plain `allow` there.
 */
export function withoutTaskAllowedBy(answer: PlacedSecretUseAnswer): PlacedSecretUseAnswer {
  if ("check" in answer && "allowedBy" in answer.check && answer.check.allowedBy === "task") {
    const { allowedBy: _allowedBy, ...check } = answer.check;
    return { check };
  }
  return answer;
}

/**
 * The same answer for a computer whose build lists no `secret-project-yes`:
 * its strict schema has no word for a project's yes, so a run one covers is a
 * plain `allow` there and its crew still asks the check's yes on its own card.
 */
export function withoutProjectAllowedBy(answer: PlacedSecretUseAnswer): PlacedSecretUseAnswer {
  const by =
    "check" in answer && "allowedBy" in answer.check
      ? answer.check.allowedBy
      : "allowedBy" in answer
        ? answer.allowedBy
        : undefined;
  return by === "project" ? withoutAllowedBy(answer) : answer;
}

/**
 * The same answer for a computer whose build lists no `secret-always-allowed`:
 * its strict schema has no word that the setting allowed the run.
 */
export function withoutAllowedBy(answer: PlacedSecretUseAnswer): PlacedSecretUseAnswer {
  if ("check" in answer && "allowedBy" in answer.check) {
    const { allowedBy: _allowedBy, ...check } = answer.check;
    return { check };
  }
  if ("receipt" in answer && "allowedBy" in answer) {
    const { allowedBy: _allowedBy, ...rest } = answer;
    return rest;
  }
  return answer;
}

/**
 * The same answer for a computer whose build lists no `secret-use-failure`:
 * its strict schema has no typed reason for a failed run.
 */
export function withoutFailure(answer: PlacedSecretUseAnswer): PlacedSecretUseAnswer {
  if (!("receipt" in answer) || !answer.receipt?.failure) return answer;
  const { failure: _failure, ...receipt } = answer.receipt;
  return { ...answer, receipt };
}

/**
 * The same answer for a computer whose build lists no `secret-library-not-loaded`:
 * its strict schema has no library fact on a receipt.
 */
export function withoutLibraryNotLoaded(answer: PlacedSecretUseAnswer): PlacedSecretUseAnswer {
  if (!("receipt" in answer) || !answer.receipt?.libraryNotLoaded) return answer;
  const { libraryNotLoaded: _libraryNotLoaded, ...receipt } = answer.receipt;
  return { ...answer, receipt };
}
