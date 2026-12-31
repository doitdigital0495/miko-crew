# The returning computer's memory check

`src/core/placed/returningComputer.integration.test.ts` has a budget of 145 s (Linux fastest 28.8 s, the bundle included).
Each of its two tests runs a vite build and the Electron binary once: a home whose heap already holds 1.5 GB opens 90 conversations again for one returned computer.
One is a computer that takes the runbook skills in every open, 18 MB each; the other lists `runbook-skills-once` and is sent them once.
That process peaks at 2 GB of memory.
