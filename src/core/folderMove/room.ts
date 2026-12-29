import { statfsSync } from "node:fs";

/** The bytes free for this user on the disk that holds `dir`. */
export function freeBytes(dir: string): number {
  const stats = statfsSync(dir);
  return Number(stats.bavail) * Number(stats.bsize);
}

/** Room left beyond what the copy writes: the databases are opened and folded, and the disk must not fill. */
export function marginFor(bytes: number): number {
  return Math.max(256 * 1024 * 1024, Math.ceil(bytes / 20));
}
