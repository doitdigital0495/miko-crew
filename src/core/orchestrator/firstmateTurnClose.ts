import type { FirstmateSeat } from "./firstmateSeat";
import type { FirstmateTurn } from "./firstmateTurn";
import { digestEntry, keepDigest } from "./seatDigest";

/**
 * One turn on the digest a seat move carries across (Q4 b, `seatDigest.ts`):
 * who it answered, the captain's words, the tools it called and its closing
 * words - capped, and never a turn's transcript.
 */
export function keepTurnDigest(
  store: Parameters<typeof keepDigest>[0],
  seat: FirstmateSeat["boundSeat"],
  turn: FirstmateTurn,
  {
    at,
    asked,
    failed,
    interrupted = false,
  }: { at: number; asked: readonly string[]; failed: boolean; interrupted?: boolean },
): void {
  if (!seat) return;
  keepDigest(
    store,
    digestEntry({
      seat: seat.identity,
      at,
      trigger: asked.length > 0 ? "captain" : "operation",
      asked,
      tools: turn.tools,
      ...(turn.closingText ? { said: turn.closingText } : {}),
      failed,
      interrupted,
    }),
  );
}
