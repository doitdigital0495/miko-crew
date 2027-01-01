import type { CoreInvokeChannel, InvokeRequest, InvokeResponse } from "@shared/ipc";
import { recoveryAnswerSchema, recoveryOperation } from "@shared/recoveryWindow";
import type { CoreServices } from "../coreServices";
import type { ViewWindows } from "../viewWindows";
import { fromAnotherWindow, SIGNED_SECRET_UPKEEP } from "./fromAWindow";

type SecretHandlers = {
  [C in Extract<CoreInvokeChannel, `miko:secrets:${string}`>]: (
    ...args: InvokeRequest<C>
  ) => Promise<InvokeResponse<C>> | InvokeResponse<C>;
};

/** The core dispatcher validates requests and authority before these controller calls. */
export function secretsHandlers(
  services: Pick<CoreServices, "secrets" | "secretBrings" | "supervisor">,
  windows: Pick<ViewWindows, "ask">,
): SecretHandlers {
  return {
    "miko:secrets:shown": async () =>
      services.secrets.shown()
        ? { shown: true, ...(await services.secrets.windowStatus()) }
        : { shown: false },
    "miko:secrets:view": () => services.secrets.view(),
    "miko:secrets:entry": (input) => services.secrets.put(input),
    "miko:secrets:link": (input) => services.secrets.putLink(input),
    "miko:secrets:paired-copy": (input) => services.secrets.pairedCopy(input),
    "miko:secrets:action": (input) => {
      if (!fromAnotherWindow() || !recoveryOperation(input.kind))
        return services.secrets.action(input);
      return services.secrets.action(input, async (deviceId, ask) => {
        const { result } = await windows.ask(
          { deviceId, name: deviceId },
          "miko:devices:secret-recovery",
          [ask],
          undefined,
          { change: SIGNED_SECRET_UPKEEP },
        );
        return recoveryAnswerSchema.parse(result);
      });
    },
    "miko:secrets:rehearse": (input) => services.secrets.rehearse(input),
    "miko:secrets:history": async () => (await services.secrets.exportHistory()) ?? null,
    "miko:secrets:approvals": ({ device }) => services.secrets.approvals(device),
    "miko:secrets:enroll": (input) => services.secrets.enroll(input),
    "miko:secrets:enroll-confirm": (input) => services.secrets.confirmEnrollment(input),
    "miko:secrets:decide": async (input) => {
      const decision = await services.secrets.decideRemotely(input);
      // As for `miko:cards:act`: the answer names the pushes it goes ahead of (`after`), so the
      // list without the decided card is among them before the answer is sent.
      services.supervisor.cards.flushBroadcast();
      return decision;
    },
    "miko:secrets:keep": (input) => services.secrets.keep(input),
    "miko:secrets:bring": (input) => services.secretBrings.bringInto(input),
  };
}
