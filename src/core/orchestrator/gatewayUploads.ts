import type { Readable } from "node:stream";

/**
 * Destroy a release file's stream and wait until it has closed. A stream the
 * host refused before reading (a missing release, a refused sign-in) may still
 * have its open queued; the upload's answer is already decided, so a late open
 * error is dropped rather than left with no listener (INF-773, INF-777).
 */
export function closed(stream: Readable): Promise<void> {
  stream.on("error", () => {});
  if (stream.closed) return Promise.resolve();
  return new Promise((resolve) => {
    stream.once("close", () => resolve());
    stream.destroy();
  });
}
