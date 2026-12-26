import { contractChange, listsChange } from "@core/connection/contractChanges";
import { HOME } from "@shared/deviceNames";
import type { CoreInvokeChannel } from "@shared/ipc";
import type { DeviceSignIns } from "@shared/signIns";

/** A home that accepts the optional computer on every sign-in, forge and custom API action. */
const COMPUTER_SIGN_IN_CHANNELS = contractChange("computer-sign-in-channels");

/**
 * Translates a unified sign-in, forge or custom API request targeting a work
 * computer back to its `miko:devices:*` alias when a paired view talks to an
 * older home that does not list `computer-sign-in-channels`.
 */
export async function signInRequestForHome(
  channel: CoreInvokeChannel,
  args: readonly unknown[],
  homeChanges: readonly string[] | null,
  readSignIns?: () => Promise<readonly DeviceSignIns[]>,
): Promise<{ channel: CoreInvokeChannel; args: readonly unknown[] }> {
  if (listsChange(homeChanges, COMPUTER_SIGN_IN_CHANNELS)) return { channel, args };

  const asTarget = (value: unknown): string | undefined =>
    typeof value === "string" && value.length > 0 ? value : undefined;

  switch (channel) {
    case "miko:accounts:custom:profiles": {
      const target = asTarget(args[0]);
      return target
        ? { channel: "miko:devices:custom:profiles", args: [target] }
        : { channel, args };
    }
    case "miko:accounts:custom:address": {
      const target = asTarget(args[1]);
      return target
        ? { channel: "miko:devices:custom:address", args: [target, args[0]] }
        : { channel, args };
    }
    case "miko:accounts:custom:review": {
      const target = asTarget(args[3]);
      if (!target) return { channel, args };
      const pem = typeof args[2] === "string" ? args[2] : undefined;
      return {
        channel: "miko:devices:custom:review",
        args: pem !== undefined ? [target, args[0], args[1], pem] : [target, args[0], args[1]],
      };
    }
    case "miko:accounts:custom:connect": {
      const target = asTarget(args[1]);
      return target
        ? { channel: "miko:devices:custom:connect", args: [target, args[0]] }
        : { channel, args };
    }
    case "miko:accounts:custom:check": {
      const target = asTarget(args[2]);
      return target
        ? { channel: "miko:devices:custom:check", args: [target, args[0], args[1]] }
        : { channel, args };
    }
    case "miko:accounts:custom:discover": {
      const target = asTarget(args[1]);
      return target
        ? { channel: "miko:devices:custom:discover", args: [target, args[0]] }
        : { channel, args };
    }
    case "miko:accounts:custom:cancel": {
      const target = asTarget(args[1]);
      return target
        ? { channel: "miko:devices:custom:cancel", args: [target, args[0]] }
        : { channel, args };
    }
    case "miko:accounts:custom:save": {
      const target = asTarget(args[2]);
      return target
        ? { channel: "miko:devices:custom:save", args: [target, args[0], args[1]] }
        : { channel, args };
    }
    case "miko:accounts:custom:recheck": {
      const target = asTarget(args[1]);
      return target
        ? { channel: "miko:devices:custom:recheck", args: [target, args[0]] }
        : { channel, args };
    }
    case "miko:accounts:add": {
      const opts = args[2] as { enterpriseHost?: string; deviceId?: string } | undefined;
      const target = asTarget(opts?.deviceId);
      if (!target) return { channel, args };
      if (opts?.enterpriseHost)
        throw new Error(
          `Update Miko Crew on ${HOME.the} before signing in with GitHub Enterprise there.`,
        );
      return { channel: "miko:devices:sign-in", args: [target, args[0], args[1]] };
    }
    case "miko:accounts:sign-in": {
      const opts = args[1] as { deviceId?: string } | undefined;
      const target = asTarget(opts?.deviceId);
      if (!target) return { channel, args };
      const accountId = asTarget(args[0]);
      const computers = readSignIns ? await readSignIns() : [];
      const computer = computers.find((entry) => entry.deviceId === target);
      const account = computer?.signIns?.accounts.find((entry) => entry.id === accountId);
      if (!account || !accountId)
        throw new Error(
          `${computer?.name ?? "That computer"} has no account with that id. Look in Settings → Intelligence.`,
        );
      return {
        channel: "miko:devices:sign-in",
        args: [
          target,
          account.providerId,
          account.kind === "api_key" ? "api_key" : "oauth",
          accountId,
        ],
      };
    }
    case "miko:auth:prompt-reply": {
      const signInId = asTarget(args[2]);
      return signInId
        ? { channel: "miko:devices:sign-in:answer", args: [signInId, args[0], args[1]] }
        : { channel, args };
    }
    case "miko:auth:cancel": {
      const signInId = asTarget(args[0]);
      return signInId
        ? { channel: "miko:devices:sign-in:cancel", args: [signInId] }
        : { channel, args };
    }
    case "miko:forges:sign-in": {
      const target = asTarget(args[1]);
      return target
        ? { channel: "miko:devices:forge-sign-in", args: [target, args[0]] }
        : { channel, args };
    }
    case "miko:forges:sign-in-browser": {
      const target = asTarget(args[1]);
      return target
        ? { channel: "miko:devices:forge-sign-in-browser", args: [target, args[0]] }
        : { channel, args };
    }
    case "miko:forges:sign-in-key": {
      const target = asTarget(args[1]);
      return target
        ? { channel: "miko:devices:forge-sign-in-key", args: [target, args[0]] }
        : { channel, args };
    }
    case "miko:forges:sign-in-cli": {
      const target = asTarget(args[1]);
      return target
        ? { channel: "miko:devices:forge-sign-in-cli", args: [target, args[0]] }
        : { channel, args };
    }
    case "miko:forges:cancel": {
      if (asTarget(args[0])) throw new Error(`Update Miko Crew on ${HOME.the} first.`);
      return { channel, args };
    }
    default:
      return { channel, args };
  }
}
