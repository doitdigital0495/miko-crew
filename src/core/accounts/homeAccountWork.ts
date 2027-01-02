import { type lateHomeCredits, startHomeCredits } from "../quota/homeCredits";
import { startHomeAccountCards } from "./homeAccountCards";
import { startHomeAccountUpkeep } from "./homeAccountUpkeep";

type Cards = Parameters<typeof startHomeAccountCards>[0];
type Upkeep = Parameters<typeof startHomeAccountUpkeep>[0];
type Credits = Parameters<typeof startHomeCredits>[0];

/** The accounts' cards, their upkeep and the run-out credits, which each read the one before it. */
export function startHomeAccountWork({
  credits,
  beforeCredits,
  ...deps
}: Cards &
  Omit<Upkeep, "claudeCards" | "syncClaudeCards" | "syncSignInAgain" | "onDeviceCredits"> &
  Omit<Credits, "cards"> & {
    credits: Pick<ReturnType<typeof lateHomeCredits>, "attach" | "onDeviceCredits">;
    /** Runs once the upkeep stands and before a credit card can rise. */
    beforeCredits: () => void;
  }) {
  const { claudeCards, syncClaudeCards, syncSignInAgain } = startHomeAccountCards(deps);
  const accountUpkeep = startHomeAccountUpkeep({
    ...deps,
    onDeviceCredits: credits.onDeviceCredits,
    syncClaudeCards,
    syncSignInAgain,
    claudeCards,
  });
  beforeCredits();
  const homeCredits = startHomeCredits({ ...deps, cards: deps.supervisor.cards.hostCards });
  credits.attach(homeCredits);
  return { claudeCards, accountUpkeep, sweeps: accountUpkeep.startSweeps(homeCredits) };
}
