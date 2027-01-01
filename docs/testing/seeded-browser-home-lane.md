# Quiet first mate inbox in browser test homes

Each browser test home boots on a throwaway folder with no signed-in account (`tests/helpers/browserFreshHome.ts`).
While its core boots and answers the window's reads, `bootAndRead` holds `FirstmateLane.prototype.drainInbox` quiet and restores it after `core.dispose()`.
Without that hold, a slow start lets a boot wake (such as a seeded task whose unstarted dispatch returns to the queue and fails with no model) outlast `WAKE_COALESCE_MS`.
The lane then fails to open a first mate session and raises `card-fm-auth` ahead of the seeded cards, along with its host-card operation task on the board.
`tests/browser-fresh-home.test.ts` holds this guarantee by waiting past `WAKE_COALESCE_MS` before reading a seeded home.
