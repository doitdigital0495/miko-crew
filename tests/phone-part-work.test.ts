import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  PHONE_APP,
  PHONE_PARTS,
  type PhonePassEnd,
  partDevices,
  partOnMac,
  phonePasses,
  phoneWork,
  phoneWorkPast,
} from "../scripts/phone-test-plan";

const onDevices = PHONE_PARTS.filter((part) => !partOnMac(part.name));

// INF-4326 (INF-4241's guard, the captain's "a guard that counts screen reads and launches per part, never seconds"):
// each pass counts its work from XCTest's own activity lines, and every gate names a part past its recorded amount in
// scripts/phone-work.json. The log is the iPhone's relaunch-first part in phone run 43667234857, one pair: the fresh
// launch, then the dark and the light relaunch (a part main has since dropped; the log is still XCTest's own lines),
// with the app's identifier changed to the one the app has since its move to the company's Apple team.
describe("a part's work", () => {
  const log = readFileSync("tests/fixtures/phone-test-plan/relaunch-first-xcodebuild.log", "utf8");
  const lines = log.split("\n");
  it("counts each top-level look into the screen and each launch, never the looks inside a tap", () => {
    const work = phoneWork(log);
    expect(work.launches).toBe(3);
    expect(work.reads).toBeGreaterThan(0);
    // One find the test asked for less is one read less.
    const find = lines.findIndex((line) => /^ {4}t = +[\d.]+s Find the /.test(line));
    expect(phoneWork(lines.filter((_, at) => at !== find).join("\n")).reads).toBe(work.reads - 1);
    // A tap's own find, inside its action, is the tap's.
    const inTap = lines.findIndex((line) => /^ {4}t = +[\d.]+s {5}Find the /.test(line));
    expect(inTap).toBeGreaterThan(-1);
    expect(phoneWork(lines.filter((_, at) => at !== inTap).join("\n")).reads).toBe(work.reads);
    // Seconds are never read: the same work at another pace counts the same.
    expect(phoneWork(log.replace(/t = +[\d.]+s/g, "t =    99.99s"))).toEqual(work);
  });
  // A launch is the tested app's own: a log of an app under another identifier counts none.
  it("counts the launches of the app the Xcode project builds", () => {
    const project = readFileSync("ios/MikoCrew/MikoCrew.xcodeproj/project.pbxproj", "utf8").split(
      "\n",
    );
    const app = project
      .filter((line) => line.includes("INFOPLIST_FILE = Info.plist;"))
      .map((line) => /PRODUCT_BUNDLE_IDENTIFIER = ([^;]+);/.exec(line)?.[1]);
    expect(app.length).toBeGreaterThan(0);
    expect(new Set(app)).toEqual(new Set([PHONE_APP]));
    expect(phoneWork(log.replaceAll(PHONE_APP, "com.example.other")).launches).toBe(0);
  });
  it("names each pass past its recorded amount or with none, and nothing for a pass with no work read", () => {
    const work = phoneWork(log);
    const jobs = phonePasses(["iphone"], {
      parts: ["talk-tasks", "join-read", "weak-link"],
      repeats: ["talk-tasks"],
    });
    const ends = jobs.map(
      (job): PhonePassEnd => ({
        outcome: "passed",
        ms: 1,
        ...(job.part === "weak-link"
          ? {}
          : { work: job.round === 3 ? { ...work, reads: work.reads + 1 } : work }),
      }),
    );
    const record = { "talk-tasks": { iphone: work } };
    expect(phoneWorkPast(jobs, ends, record)).toEqual([
      `iphone join-read made ${work.reads} screen reads and ${work.launches} app launches, and has no recorded amount`,
      `iphone talk-tasks round 3 made ${work.reads + 1} screen reads and ${work.launches} app launches, past its recorded ${work.reads} and ${work.launches}`,
    ]);
    const launched = ends.map((end) =>
      end.work ? { ...end, work: { ...end.work, reads: 0, launches: work.launches + 1 } } : end,
    );
    expect(
      phoneWorkPast(jobs, launched, { ...record, "join-read": { iphone: work } }),
    ).toHaveLength(4);
  });
  it("has a recorded amount for every part on each device it runs on, except the parts on the Mac", () => {
    const record = JSON.parse(readFileSync("scripts/phone-work.json", "utf8"));
    for (const part of onDevices) {
      expect(Object.keys(record[part.name] ?? {}).sort(), part.name).toEqual(
        [...partDevices(part.name)].sort(),
      );
      for (const device of partDevices(part.name))
        expect(record[part.name][device], `${part.name} on the ${device}`).toEqual({
          reads: expect.any(Number),
          launches: expect.any(Number),
        });
    }
    expect(Object.keys(record).sort()).toEqual(onDevices.map((part) => part.name).sort());
  });
});
