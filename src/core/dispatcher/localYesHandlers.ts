import type { CoreInvokeChannel, InvokeRequest, InvokeResponse } from "@shared/ipc";
import type { CoreServices } from "../coreServices";

type LocalYesHandlers = {
  [C in Extract<
    CoreInvokeChannel,
    "miko:local-yes:get" | "miko:local-yes:answer" | "miko:local-yes:end"
  >]: (...args: InvokeRequest<C>) => InvokeResponse<C>;
};

/**
 * The yes at this computer (docs/managed-policy.md, "A yes on this
 * computer"), read by this computer's window and answered by the person
 * here alone: the connection refuses an answer or an end from a program the
 * crew started (`PERSON_HERE_CHANNELS`).
 */
export function localYesHandlers(services: Pick<CoreServices, "localYes">): LocalYesHandlers {
  const { localYes } = services;
  return {
    "miko:local-yes:get": () => localYes.state(),
    "miko:local-yes:answer": (ask, answer) => {
      localYes.answer({ ask }, answer);
      return localYes.state();
    },
    "miko:local-yes:end": (device) => {
      localYes.end(device);
      return localYes.state();
    },
  };
}
