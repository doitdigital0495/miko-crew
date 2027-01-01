import type { CoreServices } from "../coreServices";
import type { SettingsStore } from "./settingsStore";

/** The app's cost limit per task as Settings reads and sets it. */
export function appCostLimit(
  settings: Pick<SettingsStore, "setTaskCostLimit">,
  view: CoreServices["costLimit"]["view"],
): CoreServices["costLimit"] {
  return {
    view: () => view(),
    set: async (limit) => {
      settings.setTaskCostLimit(limit);
      return view();
    },
  };
}
