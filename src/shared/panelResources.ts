import type { DiskResources } from "./diskResources.ts";
import * as m from "./i18n/messages.generated.ts";
import type {
  PanelComputerResourceReading,
  PanelComputerResources,
} from "./personal/computerContracts.ts";
import type { ComputerResourceReading, ComputerResourcesView } from "./resources.ts";

export const RESOURCE_DEMAND_RENEW_MS = 5_000;

/**
 * What a panel is given for `computers.resources`: installed memory, the one
 * figure, Mac pressure, I/O wait, known disks, the disk holding the app's own data and graphics
 * use. The raw counts stay on the published reading and never reach a panel, so a panel cannot
 * compute its own RAM used.
 */
export function panelComputerResources(view: ComputerResourcesView): PanelComputerResources {
  return {
    computers: view.computers.map((computer) => ({
      computerId: computer.computerId,
      label: computer.label,
      reading: panelReading(computer.reading),
    })),
  };
}

function panelReading(reading: ComputerResourceReading): PanelComputerResourceReading {
  if (reading.status !== "fresh") return reading;
  const { graphics, memory } = reading.observation;
  const { memoryPressure } = memory;
  const { ioWaitFraction } = reading.observation.cpu;
  const disk = appDataDisk(reading.observation.disk);
  return {
    status: "fresh",
    ageMs: reading.ageMs,
    ...(reading.disks
      ? {
          disks: reading.disks.map(({ startup, name, freeBytes, totalBytes }) => ({
            name: startup ? m.devicesStartupDisk() : name,
            freeBytes,
            totalBytes,
          })),
        }
      : {}),
    ...(reading.memoryUsedBytes === undefined ? {} : { memoryUsedBytes: reading.memoryUsedBytes }),
    ...(disk ? { disk } : {}),
    observation: {
      status: "sampled",
      epoch: reading.observation.epoch,
      sequence: reading.observation.sequence,
      sampleMs: reading.observation.sampleMs,
      cpu: {
        logicalCpus: reading.observation.cpu.logicalCpus,
        idleFraction: reading.observation.cpu.idleFraction,
        ...(ioWaitFraction === undefined ? {} : { ioWaitFraction }),
      },
      memory: {
        totalBytes: memory.totalBytes,
        ...(memoryPressure === undefined ? {} : { memoryPressure }),
      },
      ...(graphics ? { graphics: { busyFraction: graphics.busyFraction } } : {}),
    },
  };
}

/**
 * The volume holding the app's own data folder, where a computer keeps its
 * tasks and working copies unless a project lives elsewhere: the one this
 * round's probe found it on, never a disk warning's copy, which keeps the
 * location and space it started with. An incomplete reading names none, since
 * the folder may not have answered. A volume from a computer that reads no
 * used space gives nothing, never size minus free, which counts the file
 * system's reserved space as used.
 */
function appDataDisk(
  disk: DiskResources | undefined,
): { usedBytes: number; freeBytes: number; totalBytes: number } | undefined {
  if (!disk || disk.incomplete) return undefined;
  const volume = disk.volumes.find((each) => each.holdsAppData === true);
  if (volume?.usedBytes === undefined) return undefined;
  return {
    usedBytes: volume.usedBytes,
    freeBytes: volume.freeBytes,
    totalBytes: volume.totalBytes,
  };
}
