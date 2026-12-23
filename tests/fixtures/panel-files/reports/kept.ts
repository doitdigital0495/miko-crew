import type { PanelKeptFile, StoreValue } from "@mikocrew/contracts";

export function asKept(value: StoreValue | undefined): PanelKeptFile[] {
  return Array.isArray(value) ? (value as PanelKeptFile[]) : [];
}
