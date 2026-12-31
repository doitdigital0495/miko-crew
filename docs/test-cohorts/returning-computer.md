# The returning computer's memory check

`src/core/placed/returningComputer.integration.test.ts` has a budget of 145 s (Linux fastest 28.8 s, the bundle included).
It runs a vite build and the Electron binary, once: a home whose heap already holds 1.5 GB opens 90 conversations of 18 MB each again for one returned computer.
That process peaks at 2 GB of memory.
