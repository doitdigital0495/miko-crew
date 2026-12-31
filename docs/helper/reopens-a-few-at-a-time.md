# Reopens a few at a time

A computer that restarted holds none of the conversations it held, and the home opens each there again ("That computer restarts", `docs/helper.md`).

- It asks for four of them at once, in the roster's order, and for the next as each settles (`ReopenTurns`, `src/core/placed/placedState.ts`).
- Every task's words wait for its own reopen from the moment the roster is read, whether or not that reopen has been asked for.
- A computer that goes again ends the reopens still waiting, and the next contact reads a new roster.
- Each order is written as text only at its turn on the connection (`docs/connection.md`,
  "Pacing and liveness"),
  since one to a computer without `runbook-skills-once` carries every runbook skill and can take 18 MB (`docs/runbooks.md`).
