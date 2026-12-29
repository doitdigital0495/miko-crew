/**
 * Physical-system observations, not task limits or available scheduling capacity.
 * A panel sees installed memory, the one memory-used figure, Mac pressure, known disks, graphics use,
 * Linux's I/O wait share and the disk holding the app's own data.
 * It does not see the raw counts, so it cannot compute its own RAM used.
 * Unknown never means zero usage. A missing figure is unknown, never zero.
 * Ages come from the home's receiver, not a computer's wall clock.
 * Live readings stay in memory and are not history.
 */
export type PanelComputerResourceReading =
  | {
      status: "fresh";
      ageMs: number;
      /** Bytes of installed memory counted as used. Absent means unknown, never zero. */
      memoryUsedBytes?: number;
      /** The localized startup disk name and working-copy disk names with their byte counts. A missing list or disk means unknown, never zero. */
      disks?: { name: string; freeBytes: number; totalBytes: number }[];
      /**
       * The disk holding the app's own data folder, in bytes: used as df's Used,
       * free as df's Avail (what a program can still write) and the disk's size.
       * Used plus free can fall short of total by the space the file system
       * reserves. Absent means unknown, never zero.
       */
      disk?: { usedBytes: number; freeBytes: number; totalBytes: number };
      observation: {
        status: "sampled";
        epoch: string;
        sequence: number;
        sampleMs: number;
        cpu: {
          logicalCpus: number;
          idleFraction: number;
          /**
           * Linux only: the share of all processor time spent waiting on I/O, 0 to 1.
           * `idleFraction` leaves that time out of its own count, so never add or
           * subtract the two. Absent means unknown.
           */
          ioWaitFraction?: number;
        };
        memory: {
          totalBytes: number;
          /** Absent when this reading did not carry a Mac pressure level. */
          memoryPressure?: "normal" | "warning" | "critical";
        };
        /**
         * The share of the graphics chip in use, 0 to 1, which a Mac with an
         * Apple chip reads. Absent means unknown, never zero.
         */
        graphics?: { busyFraction: number };
      };
    }
  | {
      status: "unknown";
      reason:
        | "missing"
        | "stale"
        | "out-of-reach"
        | "unsupported"
        | "unavailable"
        | "invalid"
        | "timeout";
      /**
       * Linux only, 0 to 1: the share of all processor time spent waiting on I/O
       * in a window whose per-processor times refused the sample, as when a
       * processor waited on the disk the whole time. It is the only figure an
       * unknown reading carries: CPU idle, RAM and disk stay unavailable.
       * Absent means unknown.
       */
      ioWaitFraction?: number;
    };

/** computers.resources: the home (null) and each paired work computer. */
export type PanelComputerResources = {
  computers: {
    computerId: string | null;
    label: string;
    reading: PanelComputerResourceReading;
  }[];
};
