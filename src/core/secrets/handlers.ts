import type { CoreInvokeChannel, InvokeRequest, InvokeResponse } from "@shared/ipc";
import type { CoreServices } from "../coreServices";

type SecretHandlers = {
  [C in Extract<CoreInvokeChannel, `miko:secrets:${string}`>]: (
    ...args: InvokeRequest<C>
  ) => Promise<InvokeResponse<C>> | InvokeResponse<C>;
};

/** The core dispatcher validates requests and authority before these controller calls. */
export function secretsHandlers(
  services: Pick<CoreServices, "secrets" | "secretBrings">,
): SecretHandlers {
  return {
    "miko:secrets:shown": async () =>
      services.secrets.shown()
        ? { shown: true, crewOff: await services.secrets.crewOff() }
        : { shown: false },
    "miko:secrets:view": () => services.secrets.view(),
    "miko:secrets:entry": (input) => services.secrets.put(input),
    "miko:secrets:link": (input) => services.secrets.putLink(input),
    "miko:secrets:paired-copy": (input) => services.secrets.pairedCopy(input),
    "miko:secrets:action": (input) => services.secrets.action(input),
    "miko:secrets:rehearse": (input) => services.secrets.rehearse(input),
    "miko:secrets:history": async () => (await services.secrets.exportHistory()) ?? null,
    "miko:secrets:approvals": ({ device }) => services.secrets.approvals(device),
    "miko:secrets:enroll": (input) => services.secrets.enroll(input),
    "miko:secrets:enroll-confirm": (input) => services.secrets.confirmEnrollment(input),
    "miko:secrets:decide": (input) => services.secrets.decideRemotely(input),
    "miko:secrets:keep": (input) => services.secrets.keep(input),
    "miko:secrets:bring": (input) => services.secretBrings.bringInto(input),
  };
}
