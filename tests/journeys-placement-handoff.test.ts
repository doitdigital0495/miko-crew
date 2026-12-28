import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { hostEnv } from "../src/core/hostEnv";
import {
  chooserInputs,
  chooserSteps,
  loadYamlFile,
  root,
  type WorkflowStep as Step,
  workflowString,
  workflowValue,
} from "./helpers/releaseWorkflows";
import { scratchDir } from "./helpers/scratchDirs";

// Each test runs the chooser's Node steps for real: five times the slowest
// fastest run, rounded up to a whole 5 s (docs/test-cohorts.md).
vi.setConfig({ testTimeout: 5_000 });

/**
 * INF-14129's velocity review, the captain's pick "the journeys list job also
 * chooses and places journeys": a branch check's journeys-list job runs the
 * choose-journeys action on the list it read and hands the placement to
 * journeys.yml, whose own chooser then skips, so the journeys start without a
 * second checkout and install. journeys.yml keeps its chooser for a request
 * and a contributor's call, and no journey that ran before may be left out.
 */
describe("the placement the branch check hands journeys.yml", () => {
  type Job = {
    if?: string;
    "runs-on"?: string;
    strategy?: { matrix?: string & { include?: string } };
    outputs?: Record<string, string>;
    steps?: Step[];
  };
  const journeys = loadYamlFile(".github/workflows/journeys.yml") as { jobs: Record<string, Job> };
  const ci = loadYamlFile(".github/workflows/ci.yml") as {
    jobs: Record<string, Job & { with?: Record<string, string> }>;
  };
  const list = ci.jobs["journeys-list"];
  // A list journey-status.ts names on a branch that edits a journey GitHub's Mac runs too close to its line.
  const listed = {
    files: "tests/e2e/critical-path.spec.ts tests/e2e/quiet-messages.spec.ts",
    platforms: "both",
    "mac-once": "true",
    base: "origin/main",
  };
  const status = { success: false, failure: false, always: true, cancelled: false };

  /** Runs one of the action's run steps as the runner does, returning what it wrote to its outputs. */
  const runStep = (id: string, contexts: Record<string, unknown>, temp: string) => {
    const step = chooserSteps().find((each) => each.id === id);
    const env = Object.fromEntries(
      Object.entries(step?.env ?? {}).map(([name, value]) => [
        name,
        workflowString(value, contexts),
      ]),
    );
    const githubOutput = join(temp, `${id}-output`);
    writeFileSync(githubOutput, "");
    const result = spawnSync("bash", ["--noprofile", "--norc", "-e", "-c", String(step?.run)], {
      cwd: root,
      env: { ...hostEnv(), ...env, RUNNER_TEMP: temp, GITHUB_OUTPUT: githubOutput },
      encoding: "utf8",
    });
    expect(result.status, result.stderr).toBe(0);
    return Object.fromEntries(
      readFileSync(githubOutput, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
    );
  };

  /** The list job's real choice of `listed`, as its outputs and as the placement it hands on. */
  const choose = () => {
    const temp = scratchDir("placement-handoff-");
    // The Linux observations step always leaves its folder and jobs file.
    mkdirSync(join(temp, "linux-journey-times"));
    writeFileSync(join(temp, "linux-journey-jobs.json"), "[]");
    // The chooser reads which listed files the change edits against its repeat base, which the
    // list job leaves at origin/main; CI's test checkout is one commit deep and holds no
    // origin/main, so the comparison is HEAD itself, where no listed file reads as edited.
    const inputs = {
      ...chooserInputs(list, { steps: { journeys: { outputs: listed } } }),
      "repeat-base": "HEAD",
    };
    const chosen = runStep("select", { inputs }, temp);
    const covered = { proves: "true", journeys: "2" };
    const handed = runStep(
      "placement",
      { steps: { select: { outputs: chosen }, covers: { outputs: covered } } },
      temp,
    );
    return { outputs: { ...chosen, ...covered }, placement: handed.placement ?? "" };
  };

  it("chooses in journeys-list with the inputs journeys.yml's chooser gets for the same call", () => {
    const call = ci.jobs.journeys;
    expect(call?.with?.placement).toBe("${{ needs.journeys-list.outputs.journeys-placement }}");
    expect(list?.outputs?.["journeys-placement"]).toBe("${{ steps.place.outputs.placement }}");
    for (const vars of [{}, { LINUX_RUNNER: "shell-pc-linux" }]) {
      const fromList = chooserInputs(list, { steps: { journeys: { outputs: listed } }, vars });
      const needs = {
        "journeys-list": {
          outputs: {
            "journeys-files": listed.files,
            "journeys-platforms": listed.platforms,
            "journeys-mac-once": listed["mac-once"],
            "journeys-base": listed.base,
          },
        },
      };
      // The call's own inputs, as journeys.yml reads them.
      const inputs = Object.fromEntries(
        Object.entries(call?.with ?? {}).map(([name, value]) => [
          name,
          value.includes("${{")
            ? workflowValue(value, {
                needs,
                github: { event_name: "pull_request" },
                inputs: {},
                vars,
              })
            : value,
        ]),
      );
      const inCall = chooserInputs(journeys.jobs["choose-journeys"], { inputs, vars });
      expect({ ...fromList, "working-directory": "" }, JSON.stringify(vars)).toEqual({
        ...inCall,
        "working-directory": "",
      });
    }
  });

  const vars = { MAC_QUEUES: JSON.stringify({ journeys: "q-journeys" }) };
  /** journeys.yml's contexts with the list job's placement handed, and with its own chooser's outputs. */
  const ways = (outputs: Record<string, string>, placement: string) => ({
    handed: {
      inputs: { placement, hosted: false },
      needs: { "choose-journeys": { result: "skipped", outputs: {} } },
      vars,
    },
    inCall: {
      inputs: { placement: "", hosted: false },
      needs: { "choose-journeys": { result: "success", outputs } },
      vars,
    },
  });
  /** Every string in a job that reads the chooser's outputs. */
  const readsOfChooser = (value: unknown): string[] =>
    typeof value === "string"
      ? value.includes("needs.choose-journeys.outputs")
        ? [value]
        : []
      : value && typeof value === "object"
        ? Object.values(value).flatMap(readsOfChooser)
        : [];
  /** What each job after the chooser reads: whether it starts, its parts, its Mac and files. */
  const read = (contexts: ReturnType<typeof ways>["handed"]) => {
    const finished = {
      ...contexts.needs,
      "linux-overflow": { result: "success" },
      "affected-journeys": { result: "success" },
    };
    const mac = journeys.jobs["affected-journeys"];
    // Each Mac part is a matrix row, which names its files and whether it needs the project's Mac.
    const macParts =
      contexts.needs["choose-journeys"].result === "success" || contexts.inputs.placement
        ? (workflowValue(mac?.strategy?.matrix?.include ?? "", contexts) as { files: string }[])
        : [];
    return {
      chooses: workflowValue(journeys.jobs["choose-journeys"]?.if ?? "", contexts),
      linux: workflowValue(journeys.jobs["linux-overflow"]?.if ?? "", contexts, status),
      parts: workflowValue(journeys.jobs["linux-overflow"]?.strategy?.matrix ?? "", contexts),
      mac: workflowValue(mac?.if ?? "", contexts, status),
      macRunners: macParts.map((part) =>
        workflowValue(mac?.["runs-on"] ?? "", { ...contexts, matrix: part }),
      ),
      macFiles: macParts
        .map((part) =>
          workflowString(mac?.steps?.find((step) => step.id === "e2e")?.env?.FILES ?? "", {
            ...contexts,
            matrix: part,
          }),
        )
        .join(" ")
        .trim(),
      marks: workflowValue(
        journeys.jobs["mark-the-change-proved"]?.if ?? "",
        { ...contexts, needs: finished },
        status,
      ),
      // Every other value a later job reads from the chooser, such as the
      // journey count the proof's description names.
      everyRead: Object.entries(journeys.jobs)
        .filter(([id]) => id !== "choose-journeys")
        .flatMap(([id, job]) => readsOfChooser(job).map((value) => [id, value]))
        .map(([id, value]) => [id, workflowString(value ?? "", { ...contexts, needs: finished })]),
    };
  };

  it("runs every chosen journey where the chooser placed it, handed or chosen in the call", () => {
    const { outputs, placement } = choose();
    expect(JSON.parse(placement)).toEqual(outputs);
    const { handed, inCall } = ways(outputs, placement);
    const fromList = read(handed);
    expect({ ...fromList, chooses: true }).toEqual(read(inCall));
    expect(fromList.chooses).toBe(false);
    expect(read(inCall).chooses).toBe(true);
    // Every listed journey runs on Linux, and each on the Mac for mac_once.
    const parts = fromList.parts as { include: { files: string }[] };
    expect(parts.include.flatMap((part) => part.files.split(" ")).toSorted()).toEqual(
      listed.files.split(" ").toSorted(),
    );
    expect(fromList.macFiles.split(" ").toSorted()).toEqual(listed.files.split(" ").toSorted());
    expect([fromList.linux, fromList.mac, fromList.marks]).toEqual([true, true, true]);
    expect(fromList.macRunners).toContain("q-journeys");
  });

  // The fork's first pull request after the upstream merge: actions/checkout holds a pull request as its merge
  // commit and that commit's parents, so the chooser's repeat base, origin/main, named no commit there.
  it("names a pull request's base as origin/main before the list job chooses", () => {
    const steps = list?.steps ?? [];
    const naming = steps.findIndex(
      (step) => step.name === "Name the pull request's base as origin/main",
    );
    expect(naming).toBeGreaterThan(-1);
    expect(naming).toBeLessThan(steps.findIndex((step) => step.id === "place"));
    const repo = scratchDir("placement-pull-request-");
    const git = (...args: string[]) => {
      const result = spawnSync(
        "git",
        ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args],
        {
          cwd: repo,
          env: hostEnv(),
          encoding: "utf8",
        },
      );
      expect(result.status, result.stderr).toBe(0);
      return result.stdout.trim();
    };
    git("init", "--quiet", "--initial-branch=topic");
    git("commit", "--quiet", "--allow-empty", "-m", "The base branch's tip");
    const base = git("rev-parse", "HEAD");
    git("switch", "--quiet", "--create", "change");
    git("commit", "--quiet", "--allow-empty", "-m", "The pull request's change");
    git("switch", "--quiet", "--detach", base);
    git("merge", "--quiet", "--no-ff", "-m", "The pull request's merge commit", "change");
    const run = spawnSync(
      "bash",
      ["--noprofile", "--norc", "-e", "-c", String(steps[naming]?.run)],
      {
        cwd: repo,
        env: hostEnv(),
        encoding: "utf8",
      },
    );
    expect(run.status, run.stderr).toBe(0);
    expect(git("rev-parse", "refs/remotes/origin/main")).toBe(base);
  });

  it("starts no journey job from a failed chooser, and none for an empty side of a handed placement", () => {
    const starts = (id: string, contexts: Record<string, unknown>) =>
      workflowValue(journeys.jobs[id]?.if ?? "", contexts, status);
    const failed = {
      inputs: { placement: "" },
      needs: { "choose-journeys": { result: "failure", outputs: {} } },
    };
    expect([starts("linux-overflow", failed), starts("affected-journeys", failed)]).toEqual([
      false,
      false,
    ]);
    const { outputs } = choose();
    const linuxOnly = JSON.stringify({ ...outputs, count: "0", mac: "[]" });
    const handed = {
      inputs: { placement: linuxOnly },
      needs: { "choose-journeys": { result: "skipped", outputs: {} } },
    };
    expect([starts("linux-overflow", handed), starts("affected-journeys", handed)]).toEqual([
      true,
      false,
    ]);
  });

  /**
   * The rule: for every output the chooser can give, each job after it reads
   * the same start, parts, Mac, files and proof from the handed placement as
   * from the chooser's own outputs. Every combination of an empty or
   * non-empty Mac side, Linux side, project Mac and covering proof, through
   * the action's real placement step.
   */
  it("reads the same from a handed placement as from the chooser, for every kind of output", () => {
    const temp = scratchDir("placement-bounded-");
    const linuxParts = JSON.stringify({
      include: [
        { part: 1, lane: "application", files: "tests/e2e/critical-path.spec.ts", farLinux: false },
      ],
    });
    let cases = 0;
    for (const mac of ["", "tests/e2e/quiet-messages.spec.ts tests/e2e/devices.spec.ts"])
      for (const linux of [false, true])
        for (const projectMac of [true, false])
          for (const proves of ["true", "false", ""]) {
            const outputs = {
              count: String(mac ? mac.split(" ").length : 0),
              mac: JSON.stringify([{ part: "", files: mac, projectMac }]),
              "linux-count": linux ? "1" : "0",
              linux: linux ? linuxParts : JSON.stringify({ include: [] }),
              proves,
              journeys: proves ? "3" : "",
            };
            const { proves: _p, journeys: _j, ...chosen } = outputs;
            const placement =
              runStep(
                "placement",
                {
                  steps: {
                    select: { outputs: chosen },
                    covers: { outputs: { proves: outputs.proves, journeys: outputs.journeys } },
                  },
                },
                temp,
              ).placement ?? "";
            const { handed, inCall } = ways(outputs, placement);
            const label = JSON.stringify(outputs);
            expect({ ...read(handed), chooses: true }, label).toEqual(read(inCall));
            expect(read(handed).linux, label).toBe(linux);
            expect(read(handed).mac, label).toBe(Boolean(mac));
            cases++;
          }
    expect(cases).toBe(24);
  });
});
