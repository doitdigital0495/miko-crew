import {
  RISK_DIMENSIONS,
  RISK_WHY_MAX,
  type RiskDeclaration,
  riskDeclarationSchema,
} from "@shared/risk";
import { zodRefusal } from "@shared/zodRefusal";
import { CardRefusedError } from "../session/tools";

/**
 * A crewmate's declared risk, read again whatever its runtime's schema let
 * through: every dimension, a level from the three and a line of words. A
 * line's spaces are folded, so a line the model wrapped reads as one.
 * Refused in words that name what to fix.
 */
export function riskDeclarationOf(raw: unknown): RiskDeclaration {
  const folded =
    raw && typeof raw === "object"
      ? Object.fromEntries(
          Object.entries(raw as Record<string, unknown>).map(([dimension, rating]) => [
            dimension,
            rating && typeof rating === "object"
              ? {
                  ...(rating as Record<string, unknown>),
                  ...(typeof (rating as { why?: unknown }).why === "string"
                    ? { why: (rating as { why: string }).why.replace(/\s+/g, " ").trim() }
                    : {}),
                }
              : rating,
          ]),
        )
      : raw;
  const parsed = riskDeclarationSchema.safeParse(folded);
  if (parsed.success) return parsed.data;
  const text = `${zodRefusal(parsed.error, { input: folded, prefix: "risk" })} ${RISK_MISSING_REFUSAL}`;
  throw new CardRefusedError(`Card refused: ${text}`, "shape", text);
}

/** The refusal for a merge card of the task's own change that declares no risk. */
// i18n-exempt: a refusal served to a model in English
export const RISK_MISSING_REFUSAL = `a merge card carries risk: give each of ${RISK_DIMENSIONS.join(", ")} a level (low, medium or high) and why, one line of at most ${RISK_WHY_MAX} characters, and emit it again.`;
