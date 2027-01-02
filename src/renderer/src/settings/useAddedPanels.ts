import { useEffect } from "react";
import { followPolicyChanges } from "../app/followPolicy";
import { addedPresses } from "./addedPresses";
import { useSettingSave } from "./useSettingSave";

/** The panels added from elsewhere, read again whenever a row of theirs would read differently. */
export function useAddedPanels(offered = true) {
  const saved = useSettingSave(() => window.mikocrew.settings.getAddedPanels());
  const { refresh } = saved;
  useEffect(() => {
    if (!offered) return;
    void refresh();
    const again = () => void refresh();
    const stops = [
      window.mikocrew.plugins.personal.onSnapshot(again),
      followPolicyChanges(again),
      window.mikocrew.settings.onAddedChange(again),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  }, [offered, refresh]);
  return {
    ...saved,
    presses: addedPresses(saved, (id) => window.mikocrew.settings.removeAddedPanel(id)),
  };
}
