import { symlinkSync } from "node:fs";
import { join } from "node:path";
import { vi } from "vitest";
import * as hostEnvironment from "../../src/core/hostEnv";
import { stops } from "./placedWorld";
import { scratchDir } from "./scratchDirs";

/** What `placedOutside.test.ts` and `placedOutside.outOfReach.test.ts` share. Tests only. */

export function onlyFixtureTools(): void {
  // INF-1038: this computer has only its fixture's tools, not the runner's
  // task commands. hostEnv also appends installer directories, so replacing
  // process.env.PATH alone does not isolate it. Keep git for working copies;
  // withTaskShell still adds the real command path when the task is granted it.
  const bin = scratchDir("miko-crew-placed-host-bin-");
  symlinkSync("/usr/bin/git", join(bin, "git"));
  const inheritedHostEnv = hostEnvironment.hostEnv;
  const environment = vi.spyOn(hostEnvironment, "hostEnv").mockImplementation((extra) => ({
    ...inheritedHostEnv(extra),
    PATH: bin,
  }));
  stops.push(() => {
    environment.mockRestore();
  });
}

export function shellCommand(command: string) {
  return { name: "bash", args: { command, description: "Reach the integrations" } };
}

export const LENA = {
  from: "Lena Ortiz <lena@ortiz-studio.com>",
  subject: "Invoice 2214 for the October shoot",
  text: "Hi Ada,\n\nThe invoice for the October shoot is attached. Payment is due by Nov 4.\n\nThanks,\nLena",
};
export const REASON = "Lena asked for an answer about her invoice.";
