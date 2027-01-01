import { SECRET_GIVE_WORDS } from "@shared/secretGive";
import {
  SECRET_APPROVAL_CARD_WORDS,
  SECRETS_WORDS,
  type SecretDecisionNotKept,
  type SecretUseAnswer,
} from "@shared/secrets";
import {
  type CardAllowsWhere,
  offersLasting,
  type SecretAsk,
  secretStillWaiting,
  secretStoreClosed,
} from "./approvalCard";
import type { Authority } from "./authority";
import { allowingKeys, exactRunRules } from "./keptDecisions";
import { inPressTurn } from "./pressTurns";
import type { SecretPrompting } from "./prompts";
import type { ProtectedSecrets } from "./protected";
import { SECRET_REQUEST_LIFETIME_MS, type SecretRequests } from "./requests";

/**
 * A use card's answers (docs/secrets.md, "Saved decisions"): Only this time,
 * Allow for this task, For this project and Allow for 10 minutes confirm the person for this
 * use; Always allow confirms the use and sets every secret it names to
 * Always allowed together; Not now
 * refuses this use and saves nothing. Each allow takes its turn
 * (`inPressTurn`), re-checks then that the use still waits, and offers the
 * card again when no confirmation was accepted. While the system asks, a
 * waiting card stands in for this one (`SecretPrompts`). Only the allows
 * `offers.where` can carry out are offered. A give
 * takes one Allow, for good, whose confirmation says so.
 */
export function answersForUse(context: {
  owner: { protected: ProtectedSecrets; requests: SecretRequests };
  request: string;
  pending: { digest: string; expires: number };
  refs: readonly string[];
  /** The computer whose store keeps the secrets. */
  home: string;
  ask: SecretAsk & { operation: string; operations?: readonly string[] };
  now: () => number;
  /** Says a line in the status line. */
  say: (message: string) => void;
  reoffer: (message: string | undefined) => Promise<void>;
  prompting: SecretPrompting;
  /** `always` false while the administrator's policy turns Always allowed off. */
  offers: {
    where: CardAllowsWhere;
    short: boolean;
    forTask: boolean;
    /** The task's project may be given its yes now (`ProtectedSecrets.offersProject`). */
    forProject: boolean;
    always: boolean;
    /** The use hands its secret to a connection (`BrokerFacts.give`). */
    give: boolean;
  };
}): { label: string; run: () => Promise<void>; kind: SecretUseAnswer }[] {
  const { owner, request, refs, ask } = context;
  const digest = context.pending.digest;
  /** A confirmation's words, ending it unanswered once this use no longer waits. */
  const asking = (reason: string) => ({
    reason,
    asked: () => owner.requests.pending(request) !== undefined,
  });
  // A task's waiting use has no end of its own, so each confirmation takes the
  // window the use gives it now, never the one it gave when the card went up.
  const expires = () => owner.requests.pending(request)?.expires ?? context.pending.expires;
  const words = SECRET_APPROVAL_CARD_WORDS;
  const waiting = async (): Promise<boolean> => {
    if (!owner.requests.pending(request)) {
      context.say(words.gone);
      return false;
    }
    if ((await owner.protected.status()) !== "available") {
      const message = secretStoreClosed(owner.protected, context.home);
      context.say(message);
      await context.reoffer(message);
      return false;
    }
    if (!(await owner.requests.recheck(request))) {
      context.say(
        owner.requests.status(request)?.state === "invalidated" ? words.changed : words.gone,
      );
      return false;
    }
    return true;
  };
  const stillWaiting = async () => {
    if (owner.requests.status(request)?.state === "waiting") {
      const message = await secretStillWaiting(owner.protected);
      if (message) context.say(message);
      await context.reoffer(message);
    }
  };
  const confirm = async (kind: "once" | "short" | "task" | "project" | "give") => {
    const approved = await inPressTurn(owner.protected, async () => {
      if (!(await waiting())) return undefined;
      const secrets = owner.protected;
      const proof = await context.prompting([request], (signal) => {
        const reasoned = (reason: string) => ({ ...asking(reason), signal });
        return kind === "short"
          ? secrets.confirmShortRead(request, digest, expires(), reasoned(words.confirmRead))
          : kind === "task"
            ? secrets.confirmTaskUse(request, digest, expires(), reasoned(words.confirmTask))
            : kind === "project"
              ? secrets.confirmProjectUse(
                  request,
                  digest,
                  expires(),
                  reasoned(words.confirmProject(secrets.offersProject(request)?.name ?? "")),
                )
              : secrets.confirmUse(
                  request,
                  digest,
                  expires(),
                  reasoned(kind === "give" ? SECRET_GIVE_WORDS.confirm : words.confirmOnce),
                );
      });
      if (!proof) {
        await stillWaiting();
        return undefined;
      }
      // The turn ends once the program starts: the next press must not wait out this run.
      let started = () => {};
      const begun = new Promise<void>((resolve) => {
        started = resolve;
      });
      const run = owner.requests.approve(request, proof, "ended", () => started());
      await Promise.race([run, begun]);
      return { run };
    });
    if (!approved) return;
    await approved.run;
    await stillWaiting();
  };
  const always = async () => inPressTurn(owner.protected, alwaysInTurn);
  const alwaysInTurn = async () => {
    if (!(await waiting())) return;
    const authority = owner.protected.authority();
    if (!authority || !ask.operation) return;
    const metadata = await owner.protected.metadata();
    const proposal = owner.protected.proposeAuthority(
      owner.protected.widerApprovals
        ? allowingKeys(authority, refs, metadata)
        : exactRunRules(authority, [{ ask, refs }], metadata),
    );
    if (!proposal) return;
    const proofs = await context.prompting([request], (signal) =>
      owner.protected.confirmUseAndAuthority(
        { request, digest, expires: expires() },
        { digest: proposal.digest, expires: context.now() + SECRET_REQUEST_LIFETIME_MS },
        { ...asking(words.confirmAlways), signal },
      ),
    );
    if (!proofs) {
      await stillWaiting();
      return;
    }
    // The run first: the setting meets this run, and a saved decision that
    // meets a waiting use ends it. Save once the run has begun, while the confirmation is fresh,
    // never after a long run has ended.
    let began = false;
    await owner.requests.approve(request, proofs.use, "launched", () => {
      began = true;
    });
    const state = owner.requests.status(request)?.state;
    if (state === "waiting") {
      await stillWaiting();
      return;
    }
    // The yes was for this run: a use that ended before it could start, or
    // whose last check before its program failed, saves nothing.
    if (!began || state === "invalidated") {
      context.say(state === "invalidated" ? words.changed : words.gone);
      return;
    }
    context.say(await saveDecision(owner.protected, proposal.authority, proofs.authority));
  };
  const deny = async () => {
    await owner.requests.deny(request);
  };
  const { where, short, forTask, forProject, always: offersAlways } = context.offers;
  const allow = (label: string, run: () => Promise<void>, kind: SecretUseAnswer) =>
    [{ label, run, kind }] as const;
  if (context.offers.give)
    return [
      ...(where === "nowhere"
        ? []
        : allow(SECRET_GIVE_WORDS.allow, () => confirm("give"), "allow-give")),
      { label: SECRETS_WORDS.deny, run: deny, kind: "deny" },
    ];
  const lasting = offersLasting(where);
  // The footer draws the default last, so this reads Not now, the lasting
  // allow, For this project, Allow for this task, then Only this time
  // (INF-7339's plan).
  return [
    ...(where === "nowhere" ? [] : allow(SECRETS_WORDS.once, () => confirm("once"), "allow-once")),
    { label: SECRETS_WORDS.deny, run: deny, kind: "deny" },
    ...(!lasting
      ? []
      : short
        ? allow(SECRETS_WORDS.short, () => confirm("short"), "allow-short")
        : offersAlways
          ? allow(SECRETS_WORDS.always, always, "allow-always")
          : []),
    // A yes past one task is given on a computer, never on a phone.
    ...(lasting && forProject
      ? allow(SECRETS_WORDS.project, () => confirm("project"), "allow-project")
      : []),
    // Phones can sign a task yes even when no computer can sign a lasting decision.
    ...(where !== "nowhere" && forTask
      ? allow(SECRETS_WORDS.task, () => confirm("task"), "allow-task")
      : []),
  ];
}

export const NOT_KEPT: Record<
  Exclude<Awaited<ReturnType<ProtectedSecrets["saveAuthority"]>>, "stored">,
  SecretDecisionNotKept
> = { invalid: "changed", locked: "locked", unavailable: "unavailable", refused: "late" };

/**
 * Saves Always allow's decision once its run has begun, and says how that went
 * (docs/secrets.md, "Saved decisions"). The run already has its secrets, so
 * no answer here may say that no access was granted. A write that throws has
 * an unknown outcome: the owner has retired itself so the next start
 * reconciles it, and this answers `unconfirmed` instead of letting the
 * rejection reach the click's catch-all, which would say storage never opened.
 */
export async function saveDecision(
  secrets: Pick<ProtectedSecrets, "saveAuthority">,
  authority: Authority,
  proof: unknown,
): Promise<string> {
  const words = SECRET_APPROVAL_CARD_WORDS;
  try {
    const saved = await secrets.saveAuthority(authority, proof);
    return saved === "stored" ? words.allowed : words.notKept(NOT_KEPT[saved]);
  } catch {
    return words.notKept("unconfirmed");
  }
}
