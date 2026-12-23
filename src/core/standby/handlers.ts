import { splitDialAddress } from "@shared/devices";
import type { CoreInvokeChannel, InvokeRequest, InvokeResponse } from "@shared/ipc";
import { reachedNetwork } from "../connection/addresses";
import type { Standbys } from "./wiring";
import { STANDBY_WORDS } from "./words";

type StandbyHandlers = {
  [C in Extract<CoreInvokeChannel, `miko:standby:${string}`>]: (
    ...args: InvokeRequest<C>
  ) => Promise<InvokeResponse<C>> | InvokeResponse<C>;
};

/** Settings -> Devices' requests about the copies on other computers (docs/devices.md, "Keeping a copy on another computer"). */
export function standbyHandlers(
  read: (() => Standbys | undefined) | undefined,
  /** The organization's refusal while it keeps another computer's work closed, or null. */
  remoteRefused: () => string | null,
): StandbyHandlers {
  const remoteOff = () => remoteRefused() !== null;
  const refuse = () => ({
    ok: false,
    text: remoteRefused() ?? STANDBY_WORDS.noCopies,
  });
  return {
    "miko:standby:list": () => read?.()?.views() ?? { standbys: [] },
    "miko:standby:saved-addresses": (id) =>
      (
        read?.()
          ?.stream.kept()
          .find((entry) => entry.deviceId === id)?.addresses ?? []
      ).map((address) => ({
        address,
        network: reachedNetwork(splitDialAddress(address)?.host ?? ""),
      })),
    "miko:standby:name": (deviceId, on) =>
      remoteOff() ? refuse() : (read?.()?.name(deviceId, on) ?? refuse()),
    "miko:standby:keep-secrets": (deviceId) =>
      remoteOff() ? refuse() : (read?.()?.keepSecrets(deviceId) ?? refuse()),
    "miko:standby:ready": (deviceId) => {
      const standbys = read?.();
      if (!standbys || remoteOff()) throw new Error(refuse().text);
      return standbys.ready(deviceId);
    },
    "miko:standby:other-home": (other) => ({
      ok: !remoteOff() && (read?.()?.otherHome(other).ok ?? false),
    }),
    "miko:standby:keep-home": (choice) =>
      remoteOff() && choice !== "here" ? refuse() : (read?.()?.keepHome(choice) ?? refuse()),
  };
}
