import { execFile, execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it, onTestFinished } from "vitest";
import { hostEnv } from "../src/core/hostEnv";
import { startGitHttpHost } from "./helpers/gitHttpHost";
import {
  loadYamlFile,
  type WorkflowStep as Step,
  workflowString,
} from "./helpers/releaseWorkflows";
import { scratchDir } from "./helpers/scratchDirs";

describe("narrow journey checkouts", () => {
  // The accepted velocity review keeps the source, main, batches, release tags and named base, not other branches.
  it("checks out the requested version with only the refs the journey job reads", () => {
    const dir = scratchDir("miko-crew-journey-refs-");
    const repo = join(dir, "infinitary-apps");
    const env = {
      ...hostEnv(),
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_AUTHOR_NAME: "Repository CI",
      GIT_AUTHOR_EMAIL: "ci@example.com",
      GIT_COMMITTER_NAME: "Repository CI",
      GIT_COMMITTER_EMAIL: "ci@example.com",
    };
    const git = (cwd: string, ...args: string[]) =>
      execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();
    git(dir, "init", "--quiet", "-b", "main", repo);
    const commit = (message: string) => {
      git(repo, "commit", "--quiet", "--allow-empty", "-m", message);
      return git(repo, "rev-parse", "HEAD");
    };
    const main = commit("Base app version");
    git(repo, "tag", "v0.8.19-alpha.182");
    git(repo, "tag", "miko/stacked-base");
    git(repo, "branch", "infinitary-batch/1310");
    git(repo, "switch", "--quiet", "-c", "miko/stacked-base");
    const base = commit("Change ahead in the batch line");
    git(repo, "switch", "--quiet", "-c", "miko/journey-checkout");
    const source = commit("Requested journey version");
    git(repo, "update-ref", "refs/pull/1313/merge", source);
    commit("A push after the request starts");
    git(repo, "switch", "--quiet", "main");
    git(repo, "switch", "--quiet", "-c", "miko/unrelated-change");
    const unrelated = commit("Unrelated task branch");

    const routes = [
      ["journeys.yml", "choose-journeys", { change_base: base }, source, base, base],
      [
        "journeys.yml",
        "affected-journeys",
        { base: "miko/stacked-base" },
        source,
        "miko/stacked-base",
        base,
      ],
      [
        "source-journeys.yml",
        "source-desktop",
        { ref: "refs/pull/1313/merge", "repeat-base": "refs/heads/miko/stacked-base" },
        source,
        "refs/heads/miko/stacked-base",
        base,
      ],
      [
        "source-journeys.yml",
        "source-desktop",
        { ref: "miko/stacked-base" },
        base,
        "origin/main",
        main,
      ],
      [
        "source-journeys.yml",
        "source-desktop",
        { ref: "v0.8.19-alpha.182" },
        main,
        "origin/main",
        main,
      ],
      [
        "android.yml",
        "request",
        { ref: source, base: "origin/miko/stacked-base" },
        source,
        "origin/miko/stacked-base",
        base,
      ],
      [
        "android.yml",
        "request",
        { base: "origin/miko/no-longer-present" },
        source,
        "origin/miko/no-longer-present",
        undefined,
      ],
    ] as const;
    for (const [
      i,
      [file, job, inputs, expectedHead, comparison, expectedBase],
    ] of routes.entries()) {
      const workflow = loadYamlFile(`.github/workflows/${file}`) as {
        jobs: Record<string, { steps: Step[] }>;
      };
      const step = workflow.jobs[job]?.steps.find(
        ({ name }) =>
          name === "Check out the source with main, the batches and the comparison base",
      );
      const route = `${file}:${job} ${JSON.stringify(inputs)}`;
      if (!step?.run) throw new Error(`${route} has no narrow checkout step`);
      const contexts = { github: { sha: source, token: "local-fixture" }, inputs };
      const stepEnv = Object.fromEntries(
        Object.entries(step.env ?? {}).map(([key, value]) => [
          key,
          workflowString(value, contexts),
        ]),
      );
      const workspace = join(dir, `runner workspace ${i}`);
      const checkout = join(workspace, stepEnv.CHECKOUT_PATH ?? "");
      mkdirSync(checkout, { recursive: true });
      writeFileSync(join(checkout, ".previous-job"), "old workspace\n");
      const run = spawnSync("bash", ["-e", "-c", step.run], {
        cwd: dir,
        env: {
          ...env,
          ...stepEnv,
          GITHUB_WORKSPACE: workspace,
          GITHUB_SERVER_URL: `file://${dir}`,
          GITHUB_REPOSITORY: "infinitary-apps",
        },
        encoding: "utf8",
      });
      expect(run.status, `${route}\n${run.stderr}`).toBe(0);
      expect(git(checkout, "rev-parse", "HEAD"), route).toBe(expectedHead);
      expect(git(checkout, "rev-parse", "origin/main"), route).toBe(main);
      expect(git(checkout, "rev-parse", "origin/infinitary-batch/1310"), route).toBe(main);
      expect(git(checkout, "rev-parse", "v0.8.19-alpha.182"), route).toBe(main);
      if (expectedBase) {
        expect(git(checkout, "rev-parse", comparison), route).toBe(expectedBase);
        expect(git(checkout, "merge-base", comparison, "HEAD"), route).toBe(expectedBase);
      } else {
        expect(
          spawnSync("git", ["rev-parse", "--verify", comparison], { cwd: checkout, env }).status,
          route,
        ).not.toBe(0);
      }
      expect(
        // Git would otherwise download a missing commit to answer.
        spawnSync("git", ["cat-file", "-e", unrelated], {
          cwd: checkout,
          env: { ...env, GIT_NO_LAZY_FETCH: "1" },
        }).status,
        route,
      ).not.toBe(0);
      expect(git(checkout, "for-each-ref", "--format=%(refname)"), route).not.toMatch(
        /unrelated-change|refs\/tags\/inf\/stacked-base|refs\/infinitary\/checkout/,
      );
      expect(existsSync(join(checkout, ".previous-job")), route).toBe(false);
      expect(git(checkout, "config", "--local", "--list"), route).not.toMatch(
        /extraheader|local-fixture/,
      );
    }
  }, 25_000);

  // The 0.8.25 merge's pull request: GitHub took up to two minutes to pack the full history, git gave up after one,
  // and no journey ran. GitHub also refuses some unsigned reads, so the base's copies come down with the token.
  it.each([
    ["journeys.yml", "choose-journeys"],
    ["journeys.yml", "affected-journeys"],
    ["source-journeys.yml", "source-desktop"],
    ["android.yml", "request"],
  ])(
    "%s %s leaves old file contents out and signs its read of the base's copies",
    async (file, job) => {
      const dir = scratchDir("miko-crew-journey-blobs-");
      const env = {
        ...hostEnv(),
        HOME: dir,
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_TERMINAL_PROMPT: "0",
        GIT_AUTHOR_NAME: "Repository CI",
        GIT_AUTHOR_EMAIL: "ci@example.com",
        GIT_COMMITTER_NAME: "Repository CI",
        GIT_COMMITTER_EMAIL: "ci@example.com",
      };
      const repo = join(dir, "origin.git");
      const git = (cwd: string, ...args: string[]) =>
        execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();
      git(dir, "init", "--quiet", "-b", "main", repo);
      // GitHub leaves file contents out of a fetch that asks, and serves one by its id.
      for (const setting of ["uploadpack.allowFilter", "uploadpack.allowAnySHA1InWant"])
        git(repo, "config", setting, "true");
      const commit = (text: string) => {
        writeFileSync(join(repo, "sidebar.spec.ts"), text);
        git(repo, "add", "-A");
        git(repo, "commit", "--quiet", "-m", "Edit the sidebar journey");
        return git(repo, "rev-parse", "HEAD");
      };
      const older = commit("opens the sidebar\n");
      const base = commit("opens and closes the sidebar\n");
      git(repo, "switch", "--quiet", "-c", "miko/edits-a-journey");
      const source = commit("opens, closes and resizes the sidebar\n");

      const signIn = `basic ${Buffer.from("x-access-token:token-of-this-run").toString("base64")}`;
      const host = await startGitHttpHost((authorization) => authorization === signIn);
      onTestFinished(() => host.close());
      host.setRoot(dir);
      const workflow = loadYamlFile(`.github/workflows/${file}`) as {
        jobs: Record<string, { steps: Step[] }>;
      };
      const step = workflow.jobs[job]?.steps.find(
        ({ name }) =>
          name === "Check out the source with main, the batches and the comparison base",
      );
      const workspace = join(dir, "workspace");
      mkdirSync(workspace);
      // Not execFileSync, which would block the stand-in host in this process from answering.
      await promisify(execFile)("bash", ["-e", "-c", step?.run ?? "false"], {
        cwd: dir,
        env: {
          ...env,
          TOKEN: "token-of-this-run",
          SOURCE_REF: source,
          BASE_REF: "origin/main",
          CHECKOUT_PATH: ".",
          GITHUB_WORKSPACE: workspace,
          GITHUB_SERVER_URL: host.origin,
          GITHUB_REPOSITORY: "origin.git",
        },
      });
      expect(host.seen.some(({ status }) => status === 401)).toBe(false);

      // Any further download now fails, as an unsigned one GitHub refuses does.
      git(workspace, "remote", "set-url", "origin", join(dir, "gone.git"));
      expect(git(workspace, "show", "HEAD:sidebar.spec.ts")).toBe(
        "opens, closes and resizes the sidebar",
      );
      expect(git(workspace, "show", `${base}:sidebar.spec.ts`)).toBe(
        "opens and closes the sidebar",
      );
      expect(
        spawnSync("git", ["show", `${older}:sidebar.spec.ts`], { cwd: workspace, env }).status,
      ).not.toBe(0);
    },
  );
});
