import type { AccountView } from "@shared/accounts";
import { useEffect, useState } from "react";
import { useDeviceSignIns } from "./useDeviceSignIns";

export function useProjectAccountRows() {
  const [own, setOwn] = useState<AccountView[]>([]);
  const computers = useDeviceSignIns();
  useEffect(() => {
    let live = true;
    const read = () =>
      void window.mikocrew.accounts.list().then(
        (accounts) => {
          if (live) setOwn(accounts);
        },
        () => {},
      );
    read();
    const off = window.mikocrew.models.onChanged(read);
    return () => {
      live = false;
      off();
    };
  }, []);
  return { own, computers };
}
