import type { CoreInvokeChannel, InvokeRequest, InvokeResponse } from "@shared/ipc";
import type { CoreServices } from "../coreServices";
import type { AuthInteractionBridge } from "../pi/piAuth";

type SignInActionChannel = Extract<
  CoreInvokeChannel,
  | "miko:accounts:custom:profiles"
  | "miko:accounts:custom:review"
  | "miko:accounts:custom:address"
  | "miko:accounts:custom:connect"
  | "miko:accounts:custom:check"
  | "miko:accounts:custom:discover"
  | "miko:accounts:custom:cancel"
  | "miko:accounts:custom:save"
  | "miko:accounts:custom:recheck"
  | "miko:accounts:add"
  | "miko:accounts:sign-in"
  | "miko:accounts:use-saved-reset"
  | "miko:accounts:use-saved-resets"
  | "miko:forges:sign-in"
  | "miko:forges:sign-in-browser"
  | "miko:forges:sign-in-key"
  | "miko:forges:sign-in-cli"
  | "miko:forges:cancel"
  | "miko:forges:commit-identity"
  | "miko:forges:sign-out"
>;

export type SignInActionHandlers = {
  [C in SignInActionChannel]: (
    ...args: InvokeRequest<C>
  ) => Promise<InvokeResponse<C>> | InvokeResponse<C>;
};

export type SignInActionHelpers = {
  stoppable: <T>(run: (bridge: AuthInteractionBridge) => Promise<T>) => Promise<T>;
  reapplyCustomFile: () => void;
};

/**
 * Unified sign-in, forge, and custom API handlers routed through the computer
 * port (`computerPort.at(deviceId ?? null)`). Each channel takes an optional
 * computer id; absent, it acts on the home adapter.
 */
export function signInActionHandlers(
  services: CoreServices,
  helpers: SignInActionHelpers,
): SignInActionHandlers {
  const at = (deviceId: string | undefined) => services.computerPort.at(deviceId ?? null).signIns;
  const bridge = {
    stoppable: helpers.stoppable,
    claudeSignInEnded: (accountId: string) => services.claudeSignInEnded(accountId),
  };

  return {
    "miko:accounts:custom:profiles": (deviceId) => at(deviceId).custom.profiles(),
    "miko:accounts:custom:review": (baseUrl, mode, pem, deviceId) =>
      at(deviceId).custom.review(baseUrl, mode, pem ?? undefined),
    "miko:accounts:custom:address": (baseUrl, deviceId) => at(deviceId).custom.address(baseUrl),
    "miko:accounts:custom:connect": (input, deviceId) => at(deviceId).custom.connect(input),
    "miko:accounts:custom:check": (draftId, modelId, deviceId) =>
      at(deviceId).custom.check(draftId, modelId),
    "miko:accounts:custom:discover": (draftId, deviceId) => at(deviceId).custom.discover(draftId),
    "miko:accounts:custom:cancel": (draftId, deviceId) => at(deviceId).custom.cancel(draftId),
    "miko:accounts:custom:save": (draftId, paused, deviceId) =>
      at(deviceId).custom.save(draftId, paused, { reapplyCustomFile: helpers.reapplyCustomFile }),
    "miko:accounts:custom:recheck": (accountId, deviceId) => at(deviceId).custom.recheck(accountId),

    "miko:accounts:add": async (providerId, type, options) =>
      at(options?.deviceId).add(
        providerId,
        type,
        {
          enterpriseHost: options?.enterpriseHost,
          ...(options?.deviceId
            ? {
                connectedAtHome: (await services.vault.views()).some(
                  (account) => account.connected,
                ),
              }
            : {}),
        },
        bridge,
      ),
    "miko:accounts:sign-in": (accountId, options) =>
      at(options?.deviceId).signIn(accountId, { another: options?.another }, bridge),

    "miko:accounts:use-saved-reset": (accountId, options) => {
      const where = { deviceId: options?.deviceId };
      return options?.signIn
        ? helpers.stoppable((authBridge) =>
            services.redeemSavedReset(accountId, { ...where, bridge: authBridge }),
          )
        : services.redeemSavedReset(accountId, where);
    },
    "miko:accounts:use-saved-resets": async (accountId, on, options) => {
      const where = { deviceId: options?.deviceId };
      if (on && options?.signIn)
        await helpers.stoppable((authBridge) =>
          services.setUseSavedResets(accountId, on, { ...where, bridge: authBridge }),
        );
      else await services.setUseSavedResets(accountId, on, where);
      return { ok: true as const };
    },

    "miko:forges:sign-in": (host, deviceId) => at(deviceId).forges.signIn(host),
    "miko:forges:sign-in-browser": (input, deviceId) => at(deviceId).forges.signInBrowser(input),
    "miko:forges:sign-in-key": (input, deviceId) => at(deviceId).forges.signInKey(input),
    "miko:forges:sign-in-cli": (address, deviceId) => at(deviceId).forges.signInCli(address),
    "miko:forges:cancel": async (deviceId) => {
      await at(deviceId).forges.cancel();
      return services.forges.view();
    },
    "miko:forges:commit-identity": async (host, identity, revision, deviceId) => {
      await at(deviceId).forges.setCommitIdentity(host, identity, revision);
      return services.forges.view();
    },
    "miko:forges:sign-out": async (host, deviceId) => {
      await at(deviceId).forges.signOut(host);
      return services.forges.view();
    },
  };
}
