import type { CoreServices } from "../coreServices";
import type { CoreHandlers } from "./catalogDispatch";

export function deviceReachHandlers(
  services: Pick<
    CoreServices,
    "devices" | "ownComputerName" | "nearbyMacs" | "macQuestions" | "containerApps"
  >,
): Pick<
  CoreHandlers,
  | "miko:computers:container-apps"
  | "miko:devices:nearby"
  | "miko:devices:addresses"
  | "miko:devices:address:set"
  | "miko:devices:added-address:remove"
  | "miko:devices:added-address:add"
  | "miko:devices:mac-prompt"
  | "miko:devices:mac-questions"
  | "miko:devices:screen-address"
  | "miko:devices:stop-command"
> {
  return {
    "miko:computers:container-apps": (deviceId, guests) => services.containerApps(deviceId, guests),
    // Macs nearby while "By its address" is open (docs/devices.md, "Macs nearby").
    "miko:devices:nearby": (watching) => services.nearbyMacs.ask(watching),
    // Devices reads where devices find this computer: a Linux home looks at
    // its firewall again first (docs/devices.md, "A home's firewall").
    "miko:devices:addresses": () => services.devices.addressesAfterLook(),
    "miko:devices:address:set": (address) => services.devices.setAddress(address),
    "miko:devices:added-address:remove": (address) => services.devices.removeAddedAddress(address),
    // The dispatcher handles this before dispatch, where the paired window is known.
    "miko:devices:added-address:add": () => {
      throw new Error("Only a paired window gives an address.");
    },
    "miko:devices:mac-prompt": async (taskId) => {
      if (taskId) return services.macQuestions.forTask(taskId);
      const computer = services.devices.names.own() ?? services.ownComputerName;
      return (await services.nearbyMacs.needsPermission()) ? { computer } : null;
    },
    "miko:devices:mac-questions": () => services.macQuestions.standing(),
    "miko:devices:screen-address": (computerId) => services.macQuestions.screenAddress(computerId),
    "miko:devices:stop-command": (taskId, token) => services.macQuestions.stop(taskId, token),
  };
}
