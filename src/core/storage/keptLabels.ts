import { BANK_DATA_FENCE } from "@shared/bank";
import { CLICKUP_DATA_FENCE } from "@shared/clickup";
import { EBOEKHOUDEN_DATA_FENCE } from "@shared/eboekhouden";
import { GOOGLE_DATA_FENCE } from "@shared/outsideData";
import { X_DATA_FENCE } from "@shared/x";

/**
 * The labels whose words leave once their days pass, by which the app's
 * database finds rows holding any: an integration that keeps words
 * (`keptOutsideKinds`) keeps them under one of these.
 */
export const KEPT_LABELS = [
  GOOGLE_DATA_FENCE,
  X_DATA_FENCE,
  BANK_DATA_FENCE,
  CLICKUP_DATA_FENCE,
  EBOEKHOUDEN_DATA_FENCE,
] as const;

/**
 * Whether a column's text may hold a mark, an opening or a closing one, of
 * a label whose words leave: the record also marks thousands of texts whose
 * words stay. A partial index repeats it as its filter, and SQLite uses such
 * an index only for a query holding that same term.
 */
export function outsideMarkIn(column: string): string {
  // i18n-exempt: SQL, never shown to a person
  return `(${KEPT_LABELS.map((label) => `instr(${column}, '${label} fence=') > 0`).join(" OR ")})`;
}
