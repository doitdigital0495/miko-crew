import { vi } from "vitest";

/** The most one buffer may take under `limitAllocations`. */
export const ALLOCATION_LIMIT = 16 * 1024 * 1024;

/**
 * Electron 43.8.13 gives no single buffer over 2,145,386,496 bytes, and a
 * 2.29 GB conversation was read in one. Its limit, scaled down to
 * 16 MiB so a check reads a small file. `vi.restoreAllMocks` lifts it.
 */
export function limitAllocations(): void {
  for (const name of ["alloc", "allocUnsafe", "allocUnsafeSlow"] as const) {
    const real = Buffer[name].bind(Buffer) as (size: number) => Buffer;
    vi.spyOn(Buffer, name).mockImplementation(((size: number) => {
      if (size > ALLOCATION_LIMIT) throw new RangeError("Array buffer allocation failed");
      return real(size);
    }) as never);
  }
}
