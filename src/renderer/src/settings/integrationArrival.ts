import { useEffect } from "react";
import { useShellStore } from "../app/store";

/**
 * Opens what a card names on this tab (`settingsItem` "slack?name=…") once the
 * tab has loaded, with what the card asked for; nothing starts before the
 * person's own press.
 */
export function useIntegrationArrival(
  item: string,
  loaded: boolean,
  open: (asked: URLSearchParams) => void,
): void {
  const arrival = useShellStore((s) =>
    s.settingsItem?.section === "integrations" &&
    (s.settingsItem.item === item || s.settingsItem.item.startsWith(`${item}?`))
      ? s.settingsItem.item
      : null,
  );
  useEffect(() => {
    if (!arrival || !loaded) return;
    useShellStore.getState().clearSettingsItem();
    open(new URLSearchParams(arrival.slice(item.length)));
  }, [arrival, loaded, item, open]);
}

/** The name a card asked for, as a setup takes it. */
export function namedIn(asked: URLSearchParams): { name?: string } {
  const name = asked.get("name");
  return name ? { name } : {};
}
