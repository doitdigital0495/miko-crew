import { join } from "node:path";
import type { UnremovedMounts } from "@shared/folderMounts";
import { saidLine, saidPart } from "@shared/i18n/said";
import { cutText } from "@shared/textCut";
import {
  followsProjectAddress,
  type WorkOrderChannel,
  type WorkOrderRequest,
  type WorkOrderResponse,
} from "@shared/work";
import { FolderHoldsMount } from "../folderMounts";
import type { ModelSession } from "../session/session";
import { withUnpacked } from "../storage/packedSession";
import { HANDOVER_IN_DIR_NAME } from "../tasks/handoverFiles";
import { CopyInUse } from "../workspace/copyInUse";
import { ForgeAuthRequiredError, OrganizationBlocksError } from "../workspace/forgeAuth";
import type { MovedFolders } from "../workspace/workMove";
import type { PlacedTaskState, PlacedTasks } from "./placedTasks";
import { RuntimeNotReady, type WorkingCopies } from "./workingCopies";

/** What a working copy's order reads and writes of a conversation `SessionHost` holds here. */
export type CopyingConversation = {
  readonly task: string;
  state: PlacedTaskState;
  session: ModelSession | null;
  opening: Promise<void> | null;
  /** Each order applied, by id, with its answer. */
  readonly orders: Map<string, unknown>;
  /** The working copy's orders being done now, by id: one asked again waits for the same. */
  copying: Map<string, Promise<unknown>>;
};

/** What a working copy's order asks of `SessionHost`, which holds the conversations. */
export type WorkingCopyHost<H extends CopyingConversation> = {
  copies: WorkingCopies | undefined;
  tasks: PlacedTasks;
  /** The task's conversation, read from its folder when it is not held yet. */
  hold(task: string): H;
  /** Keeps an applied order and its answer (`SessionHost.remember`). */
  remember(held: H, orderId: string, answer: unknown): void;
  /** Whether the conversation is working (`SessionHost.busy`). */
  busy(held: H): boolean;
  /** Lets go of the open conversation without closing it, so it can open again. */
  releaseConversation(held: H): Promise<void>;
};

/**
 * An order about a task's working copy (docs/helper.md, "Its working
 * copies"). Those that act carry an id and are answered as they were when
 * asked again, but for a keep, which reads the working copy again; they
 * run beside the conversation's own orders, so a long clone or install
 * never holds a steer or an abort.
 */
export async function workingCopyOrder<H extends CopyingConversation>(
  host: WorkingCopyHost<H>,
  channel: WorkOrderChannel,
  request: unknown,
): Promise<unknown> {
  const copies = host.copies;
  if (!copies) throw new Error("This computer keeps no working copies.");
  switch (channel) {
    case "miko:working-copy:source-ref": {
      const [source] = request as WorkOrderRequest<"miko:working-copy:source-ref">;
      const file = `${host.tasks.folders(source.task).sourceCards}/${source.name}`;
      return copies.sourceRef(source, file);
    }
    case "miko:working-copy:revision": {
      const [
        {
          task,
          headSha,
          builtOn,
          batchBases,
          freshReading,
          workingBranch,
          since,
          fileStats,
          countFrom,
          landed,
          ownEarlier,
        },
      ] = request as WorkOrderRequest<"miko:working-copy:revision">;
      return copies.revision(
        task,
        headSha,
        builtOn,
        batchBases,
        freshReading,
        workingBranch,
        since,
        fileStats,
        countFrom?.map((head) => ({
          head,
          landed: landed?.find(({ version }) => version === head)?.merge,
        })),
        ownEarlier,
      );
    }
    case "miko:working-copy:status": {
      const [{ task, pushed, includeMarkedBranches, expectedHead }] =
        request as WorkOrderRequest<"miko:working-copy:status">;
      return copies.status(task, pushed, { includeMarkedBranches, expectedHead });
    }
    case "miko:working-copy:check-files": {
      const [{ task, files }] = request as WorkOrderRequest<"miko:working-copy:check-files">;
      return { checks: copies.checkFiles(task, files) };
    }
    case "miko:working-copy:read": {
      const [{ task, ref, offset }] = request as WorkOrderRequest<"miko:working-copy:read">;
      return copies.read(task, ref, offset);
    }
    case "miko:working-copy:bundle": {
      const [{ task, ref, have, branch }] = request as WorkOrderRequest<"miko:working-copy:bundle">;
      return copies.bundle(task, ref, have, branch);
    }
    case "miko:working-copy:seed": {
      const [seed] = request as WorkOrderRequest<"miko:working-copy:seed">;
      return copies.seed(seed);
    }
    case "miko:working-copy:artifact": {
      const [piece] = request as WorkOrderRequest<"miko:working-copy:artifact">;
      return copies.artifact(piece);
    }
    case "miko:working-copy:move-check": {
      const [check] = request as WorkOrderRequest<"miko:working-copy:move-check">;
      // As `move-in` refuses it, read from what the conversation saved, holding nothing.
      // A conversation an earlier stay closed is that stay's to clear: the
      // landing's stay begins over it, as `move-in` begins it.
      const saved = host.tasks.state(check.task);
      const ended = check.stay !== undefined && saved.stay !== undefined && saved.stay < check.stay;
      if (!check.leftGoes && saved.closed && !ended)
        return {
          outcome: "refused",
          kind: "closed",
          ...saidLine(saidPart("crewmateMoveRefusedClosed")),
        } satisfies WorkOrderResponse<"miko:working-copy:move-check">;
      return copies.rehearseMoveIn(check);
    }
    default:
      break;
  }
  const [fields] = request as [{ task: string; orderId: string }];
  const held = host.hold(fields.task);
  const saved = held.orders.get(fields.orderId);
  const retryingPreparation = channel === "miko:working-copy:prepare" && preparationUnknown(saved);
  // A keep answers what the working copy holds now, which an earlier
  // version may have read short of its branch; keeping again what is
  // already kept answers the same commit.
  const keeping = channel === "miko:working-copy:keep";
  if (held.orders.has(fields.orderId) && !retryingPreparation && !keeping) return saved;
  const running = held.copying.get(fields.orderId);
  if (running) return running;
  const run = (async () => {
    let answer: unknown;
    switch (channel) {
      case "miko:working-copy:prepare": {
        const [prepare] = request as WorkOrderRequest<"miko:working-copy:prepare">;
        if (held.state.closed)
          throw new Error("This task's conversation was closed here, so it takes no working copy.");
        if (prepare.base && held.state.running)
          throw new Error("The conversation is running; its working copy cannot move yet.");
        // Persist uncertainty before any asynchronous preparation. After a
        // restart a failed reconciliation cannot prove the earlier work ended.
        host.remember(held, fields.orderId, { refused: "preparation-unknown" });
        try {
          answer = await copies.prepare(
            prepare.task,
            prepare.project,
            prepare.seed,
            prepare.base,
            prepare.branch,
            prepare.workingBranch,
            prepare.local,
            prepare.runsIn,
            followsProjectAddress(fields.orderId),
          );
        } catch (caught) {
          // The host wants this computer's own sign-in: a typed answer, so
          // the home holds the task for it rather than reading the words
          // of a failure (docs/forge.md, "A computer's own sign-in").
          if (retryingPreparation) {
            answer = { refused: "preparation-unknown" };
            break;
          }
          if (!(caught instanceof ForgeAuthRequiredError)) {
            answer = {
              refused: "preparation-failed",
              message: cutText(caught instanceof Error ? caught.message : String(caught), 2000),
              ...(caught instanceof RuntimeNotReady ? { runtime: caught.fact } : {}),
              ...(caught instanceof OrganizationBlocksError ? { block: caught.block } : {}),
            };
            break;
          }
          const refused: WorkOrderResponse<"miko:working-copy:prepare"> = {
            refused: "forge-sign-in",
            host: caught.host,
            // A long server address fits the order's word; the home names the host itself.
            name: caught.place.slice(0, 64),
          };
          answer = refused;
        }
        break;
      }
      case "miko:working-copy:install":
        answer = await copies.install(held.task);
        break;
      case "miko:working-copy:keep": {
        // Its conversation is closed for good first, so nothing changes the copy after.
        if (held.session || held.opening || held.state.running)
          throw new Error("This task's conversation is still open here.");
        const [keep] = request as WorkOrderRequest<"miko:working-copy:keep">;
        try {
          answer = await copies.keep(held.task, keep.always === true);
        } catch (caught) {
          return { kept: null, mounts: mountsAsked(keep, caught) };
        }
        break;
      }
      case "miko:working-copy:adopt-branch": {
        const [adopt] = request as WorkOrderRequest<"miko:working-copy:adopt-branch">;
        await copies.adoptBranch(
          held.task,
          adopt.from,
          adopt.to,
          adopt.restore === true,
          adopt.expectedHead,
        );
        answer = { ok: true };
        break;
      }
      case "miko:working-copy:retire": {
        const [retire] = request as WorkOrderRequest<"miko:working-copy:retire">;
        if (retire.discard) {
          // As a keep's: nothing may change the copy while it goes.
          if (held.session || held.opening || held.state.running)
            throw new Error("This task's conversation is still open here.");
          await copies.discard(held.task);
        } else {
          try {
            await copies.retire(held.task, retire.kept);
          } catch (caught) {
            // Never kept as the order's answer: the home asks again under the
            // same id once the program may have ended.
            if (caught instanceof CopyInUse && retire.tellInUse)
              return { refused: "in-use", reason: caught.reason };
            return { ok: true, mounts: mountsAsked(retire, caught) };
          }
        }
        answer = { ok: true };
        break;
      }
      case "miko:working-copy:move-out": {
        // Moving to another computer (docs/helper.md, "Moving a started
        // task"): only between turns, with nothing it started still
        // running, and the conversation let go, never closed, so the task
        // can run here again if the move does not finish.
        if (host.busy(held)) throw new Error("This task's conversation is in a turn here.");
        if (host.tasks.jobs(held.task).some((job) => !job.exit && !job.stoppedAt))
          throw new Error("A command this task started is still running here.");
        await host.releaseConversation(held);
        const [out] = request as WorkOrderRequest<"miko:working-copy:move-out">;
        // An earlier stay's may be packed here, and the computer it moves to may not read that.
        const leaving = movedFolders(host.tasks, held.task);
        answer = await withUnpacked(leaving.sessions, () =>
          copies.moveOut(held.task, leaving, out?.keep),
        );
        break;
      }
      case "miko:working-copy:move-in": {
        const [move] = request as WorkOrderRequest<"miko:working-copy:move-in">;
        if (held.state.closed)
          throw new Error(
            "This task's earlier conversation here was closed and is not removed yet, so it takes no moved work.",
          );
        const sources = host.tasks.folders(held.task).sourceCards;
        // What arrives takes the place of an earlier stay's file by name, so none may stand packed.
        const arriving = movedFolders(host.tasks, held.task);
        answer = await withUnpacked(arriving.sessions, () =>
          copies.moveIn(
            move,
            {
              ...(move.bundle ? { bundle: join(sources, move.bundle.name) } : {}),
              ...(move.pack ? { pack: join(sources, move.pack.name) } : {}),
            },
            arriving,
          ),
        );
        break;
      }
      default:
        throw new Error(`${channel} is not a request this computer answers.`);
    }
    if ((channel === "miko:working-copy:prepare" && !preparationUnknown(answer)) || keeping)
      held.orders.delete(fields.orderId);
    host.remember(held, fields.orderId, answer);
    return answer;
  })();
  held.copying.set(fields.orderId, run);
  try {
    return await run;
  } finally {
    held.copying.delete(fields.orderId);
  }
}

/**
 * Why a copy stays, for a home that asked to be told what is mounted in it;
 * any other failure, and every one to an older home, fails the order. Never
 * final, so its caller answers it unremembered: the next contact asks again.
 */
function mountsAsked(order: { sayMounts?: true }, caught: unknown): UnremovedMounts {
  if (!order.sayMounts || !(caught instanceof FolderHoldsMount)) throw caught;
  return caught.mounts;
}

/** The task's own folders a move carries, here (`workMove.ts`). */
function movedFolders(tasks: PlacedTasks, task: string): MovedFolders & { sessions: string } {
  const folders = tasks.ensure(task);
  return {
    evidence: folders.evidence,
    "card-bodies": folders.cardBodies,
    "source-cards": folders.sourceCards,
    sessions: folders.sessions,
    handover: join(folders.temp, HANDOVER_IN_DIR_NAME),
  };
}

function preparationUnknown(value: unknown): boolean {
  return (
    value !== null &&
    typeof value === "object" &&
    "refused" in value &&
    value.refused === "preparation-unknown"
  );
}
