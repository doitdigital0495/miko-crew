/**
 * The signals that stop this app, its window, `<app> run` and `<app> work`
 * alike: Ctrl-C, its starter, service or the computer's restart stopping it,
 * its terminal closing.
 */
export const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

export type StopSignal = (typeof STOP_SIGNALS)[number];

/** Listens for each stop signal, and answers how to stop listening. */
export function onStopSignals(listener: (signal: StopSignal) => void): () => void {
  const listeners = STOP_SIGNALS.map((signal) => [signal, () => listener(signal)] as const);
  for (const [signal, heard] of listeners) process.on(signal, heard);
  return () => {
    for (const [signal, heard] of listeners) process.off(signal, heard);
  };
}
