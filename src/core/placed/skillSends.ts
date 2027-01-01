import { type PlacedSpec, workOrders } from "@shared/work";
import { contractChange } from "../connection/contractChanges";
import { skillDigest } from "../session/heldSkills";
import type { WorkDevices } from "./workDevices";

/** A computer is sent each runbook skill's files once, and opens name them by digest (`runbook-skills-once.md`). */
export const RUNBOOK_SKILLS_ONCE = contractChange("runbook-skills-once");

/** A computer that lets files go between their send and their open is sent them this often. */
const SENDS_PER_OPEN = 3;

type Skills = NonNullable<PlacedSpec["runbookSkills"]>;

/**
 * Sends each computer the runbook skills its opens name, and remembers what
 * it was sent for as long as it stays in reach. Opens asked together share
 * one send: the skills run to megabytes, and a returned computer is asked to
 * open many conversations with the same ones.
 */
export class SkillSends {
  /** Per computer, each digest's send, settled once that computer holds the files. */
  private readonly sent = new Map<string, Map<string, Promise<unknown>>>();

  constructor(
    private readonly options: {
      devices: Pick<WorkDevices, "ask">;
      takes: (deviceId: string) => boolean;
    },
  ) {}

  /** It went out of reach: it may come back having restarted, holding none. */
  forget(deviceId: string): void {
    this.sent.delete(deviceId);
  }

  /** Asks an open with its skills named, once that computer holds them; one without the change takes them whole. */
  async open(
    deviceId: string,
    spec: PlacedSpec,
    ask: (spec: PlacedSpec) => Promise<unknown>,
  ): Promise<unknown> {
    const { runbookSkills: skills, ...rest } = spec;
    if (!skills?.length || !this.options.takes(deviceId)) return ask(spec);
    const runbookSkillRefs = skills.map(({ name, files }) => ({
      name,
      digest: skillDigest(files),
    }));
    for (let sends = 1; ; sends += 1) {
      const relied = this.send(deviceId, skills);
      await Promise.all(relied.values());
      const answer = await ask({ ...rest, runbookSkillRefs });
      const { needsSkills } = workOrders["miko:session:open"].response.parse(answer);
      if (!needsSkills || sends === SENDS_PER_OPEN) return answer;
      const there = this.sent.get(deviceId);
      // Only what this open relied on: another open may be sending them anew already.
      for (const digest of needsSkills)
        if (there?.get(digest) === relied.get(digest)) there?.delete(digest);
    }
  }

  private send(deviceId: string, skills: Skills): Map<string, Promise<unknown>> {
    const there = this.sent.get(deviceId) ?? new Map<string, Promise<unknown>>();
    this.sent.set(deviceId, there);
    const relied = new Map<string, Promise<unknown>>();
    const missing = new Map<string, Skills[number]["files"]>();
    for (const { files } of skills) {
      const digest = skillDigest(files);
      const under = there.get(digest);
      if (under) relied.set(digest, under);
      else missing.set(digest, files);
    }
    if (missing.size === 0) return relied;
    const sending = this.options.devices.ask(deviceId, "miko:session:skills", [
      { skills: [...missing].map(([digest, files]) => ({ digest, files })) },
    ]);
    for (const digest of missing.keys()) {
      there.set(digest, sending);
      relied.set(digest, sending);
    }
    void sending.catch(() => {
      for (const digest of missing.keys()) if (there.get(digest) === sending) there.delete(digest);
    });
    return relied;
  }
}
