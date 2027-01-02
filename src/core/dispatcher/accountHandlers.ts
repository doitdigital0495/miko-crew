import type { CoreInvokeChannel, InvokeRequest, InvokeResponse } from "@shared/ipc";
import { isOneActiveProvider } from "@shared/providers";
import { clientSetup } from "../accounts/clientSetup";
import { activateOneActiveAndMoveTasks } from "../accounts/oneActiveSwitch";
import type { CoreServices } from "../coreServices";
import { accountKeyOn } from "../placed/placedAccounts";

type AccountHandlers = {
  [C in Extract<
    CoreInvokeChannel,
    | "miko:auth:missing-clients"
    | "miko:auth:install-client"
    | "miko:accounts:try-again"
    | "miko:accounts:remove"
    | "miko:accounts:rename"
    | "miko:accounts:set-enabled"
    | "miko:accounts:keep-going"
    | "miko:accounts:use-on"
    | "miko:accounts:pin"
    | "miko:accounts:allowance-reader"
    | "miko:accounts:allowance-reader-check"
    | "miko:accounts:budget"
    | "miko:accounts:allowance-reader-offers"
    | "miko:accounts:allowance-reader-offer"
    | "miko:spent-starts"
    | "miko:spent-starts:answer"
  >]: (...args: InvokeRequest<C>) => Promise<InvokeResponse<C>> | InvokeResponse<C>;
};

/**
 * Where each account or project sign-in change names the computer that runs
 * work it is for (`computer-account-settings`), by its request's index:
 * the dispatcher reads that computer's own accounts or sign-ins for its trail.
 */
const CHANGES_THERE: Partial<Record<string, number>> = {
  "miko:accounts:keep-going": 2,
  "miko:accounts:allowance-reader": 2,
  "miko:accounts:use-on": 2,
  "miko:accounts:use-saved-resets": 2,
  "miko:accounts:rename": 2,
  "miko:accounts:set-enabled": 2,
  "miko:accounts:pin": 2,
  "miko:accounts:remove": 1,
  "miko:accounts:try-again": 1,
  "miko:models:check": 1,
  "miko:forges:commit-identity": 3,
  "miko:forges:sign-out": 1,
};

/** The computer a request's argument names: by its id, or as its options' `deviceId`. */
export function requestTarget(argument: unknown): string | undefined {
  const named =
    typeof argument === "string"
      ? argument
      : (argument as { deviceId?: unknown } | null | undefined)?.deviceId;
  return typeof named === "string" ? named : undefined;
}

/** The computer such a change is for. */
export function changeThere(channel: string, args: readonly unknown[]): string | undefined {
  const index = CHANGES_THERE[channel];
  return index === undefined ? undefined : requestTarget(args[index]);
}

/**
 * An account's own settings and its disconnect, on the computer that holds
 * it: this Mac's own, or a computer that runs work's own (docs/helper.md,
 * "Its own sign-ins"), each through the computer port. The core dispatcher
 * validates requests and authority before these calls.
 */
export function accountHandlers(services: CoreServices): AccountHandlers {
  const at = (deviceId: string | undefined) => services.computerPort.at(deviceId ?? null).signIns;
  const setupClients = clientSetup(services);
  return {
    "miko:auth:missing-clients": setupClients.missing,
    "miko:auth:install-client": setupClients.install,
    "miko:accounts:try-again": async (accountId, deviceId) => {
      await at(deviceId).set({ kind: "refusal", accountId, refused: false });
      return { ok: true as const };
    },
    "miko:accounts:remove": async (accountId, deviceId) => {
      const change = await services.moveBeforeDisconnect(accountKeyOn(deviceId ?? null, accountId));
      await at(deviceId).set({ kind: "remove", accountId });
      if (change)
        services.firstmate.notifyOp({ facts: { kind: "claude-disconnected", ...change } }, "agent");
      return { ok: true as const };
    },
    "miko:accounts:rename": async (accountId, label, deviceId) => {
      await at(deviceId).set({ kind: "rename", accountId, label });
      return { ok: true as const };
    },
    "miko:accounts:set-enabled": async (accountId, enabled, deviceId) => {
      await at(deviceId).set({ kind: "set-enabled", accountId, enabled });
      return { ok: true as const };
    },
    "miko:accounts:keep-going": async (accountId, on, deviceId) => {
      await services.setKeepGoingOnCredits(accountId, on, deviceId);
      return { ok: true as const };
    },
    "miko:accounts:allowance-reader": async (accountId, command, deviceId) => {
      await at(deviceId).set({ kind: "allowance-reader", accountId, command });
      return { ok: true as const };
    },
    "miko:accounts:allowance-reader-check": (command, deviceId) =>
      at(deviceId).checkReader(command),
    "miko:accounts:budget": async (accountId, budget) => {
      await services.setBudget(accountId, budget);
      return { ok: true as const };
    },
    "miko:accounts:use-on": async (accountId, projects, deviceId) => {
      await at(deviceId).set({ kind: "use-on", accountId, projects });
      return { ok: true as const };
    },
    "miko:accounts:allowance-reader-offers": () => services.settings.allowanceReaderOffers(),
    "miko:spent-starts": () => services.supervisor.starts.spent.cardsUp(),
    "miko:spent-starts:answer": (deviceId, level, choice) => {
      services.supervisor.starts.spent.answerFromWords(deviceId, level, choice);
      return { ok: true as const };
    },
    "miko:accounts:allowance-reader-offer": (accountId, state) => {
      services.settings.setAllowanceReaderOffer(accountId, state, Date.now());
      return { ok: true as const };
    },
    "miko:accounts:pin": async (providerId, accountId, deviceId) => {
      if (accountId !== null && isOneActiveProvider(providerId)) {
        const computer = deviceId ?? null;
        await activateOneActiveAndMoveTasks({
          toAccountKey: accountKeyOn(computer, accountId),
          providerId,
          port: services.computerPort,
          settings: services.settings,
          firstmate: services.firstmate,
          tasks: services.tasks,
          boundAccount: (taskId) => services.supervisor.boundAccount(taskId),
          switchAccount: (taskId, toKey, opts) =>
            services.supervisor.moves.switchAccount(taskId, toKey, opts),
          broadcastEvent: services.broadcastEvent,
        });
        return { ok: true as const };
      }
      await at(deviceId).set({ kind: "pin", providerId, accountId });
      return { ok: true as const };
    },
  };
}
