import type { ModelSession } from "../session/session";
import type { FirstmateSeat } from "./firstmateSeat";
import type { FirstmateTurn } from "./firstmateTurn";
import { digestEntry, keepDigest } from "./seatDigest";

/**
 * Runs a turn's close. One that throws never reaches its own release, and a
 * first mate left busy reads nothing more from its lane, so it is released
 * here.
 */
export function releaseIfCloseThrows(close: () => void, release: () => void): void {
  try {
    close();
  } catch (caught) {
    console.warn("[firstmate] the turn could not be closed:", caught);
    release();
  }
}

/** Where the turn's prompt landed. Only provenance: the turn closes without it. */
export function servedAtClose(session: ModelSession): ReturnType<ModelSession["servedState"]> {
  try {
    return session.servedState();
  } catch (caught) {
    console.warn("[firstmate] the served record could not be read at turn end:", caught);
    return undefined;
  }
}

/**
 * One turn on the digest a seat move carries across (Q4 b, `seatDigest.ts`):
 * who it answered, the captain's words, the tools it called and its closing
 * words - capped, and never a turn's transcript.
 */
export function keepTurnDigest(
  store: Parameters<typeof keepDigest>[0],
  seat: FirstmateSeat["boundSeat"],
  turn: FirstmateTurn,
  { at, asked, failed }: { at: number; asked: readonly string[]; failed: boolean },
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
    }),
  );
}
