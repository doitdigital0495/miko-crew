import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  isSavedDataSchemaPath,
  resolveForkRelease,
  SAVED_DATA_GO_BACK_FILES,
  validateForkReleaseSource,
  validateForkVersion,
} from "../scripts/fork-release.ts";
import { scratchDir } from "./helpers/scratchDirs";

// Which commit and version a fork release may be cut from (`docs/alpha.md`, "Fork releases").

function git(cwd: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Fork Release Test",
      GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Fork Release Test",
      GIT_COMMITTER_EMAIL: "test@example.com",
    },
  }).trim();
}

function initFixtureRepo(options?: {
  upstreamReleaseSource?: boolean;
  addMigration?: boolean;
  bumpFormatRevision?: boolean;
  omitTooling?: boolean;
  goBackFiles?: readonly string[];
}) {
  const dir = scratchDir("fork-release-repo-");
  git(dir, ["init", "-b", "main"]);
  mkdirSync(join(dir, "packaging"), { recursive: true });
  mkdirSync(join(dir, "src/core/storage"), { recursive: true });
  mkdirSync(join(dir, "scripts"), { recursive: true });
  writeFileSync(
    join(dir, "packaging/release-source.json"),
    JSON.stringify({
      repository: "infinitary-labs/infinitary-apps",
      downloadBase: "https://downloads.getinfinitary.com/",
      releasePage: "https://getinfinitary.com/alpha-downloads/",
    }),
  );
  writeFileSync(join(dir, "src/core/storage/migrations.ts"), "export const MIGRATIONS = [1];\n");
  writeFileSync(
    join(dir, "src/core/storage/savedDataCompatibility.ts"),
    "export const PERSISTED_FORMAT_REVISION = 1;\n",
  );
  writeFileSync(join(dir, "src/core/storage/taskEventStore.ts"), "export const v = 1;\n");
  git(dir, ["add", "."]);
  git(dir, ["commit", "-m", "chore: upstream base"]);
  git(dir, ["tag", "v0.8.19-alpha.190"]);

  if (!options?.upstreamReleaseSource) {
    writeFileSync(
      join(dir, "packaging/release-source.json"),
      JSON.stringify({
        repository: "doitdigital0495/infinitary-apps",
        downloadBase: "https://infinitary-vm.tail1dbb2d.ts.net/",
        releasePage: "https://github.com/doitdigital0495/infinitary-apps/releases",
      }),
    );
  }
  if (!options?.omitTooling) {
    writeFileSync(join(dir, "scripts/fork-release.ts"), "export {};\n");
  }
  writeFileSync(join(dir, "src/core/storage/taskEventStore.ts"), "export const v = 2;\n");
  git(dir, ["add", "."]);
  git(dir, ["commit", "-m", "chore(release): publish the previous fork release"]);
  git(dir, ["tag", "v0.8.19-alpha.9008"]);
  writeFileSync(join(dir, "src/core/storage/taskEventStore.ts"), "export const v = 3;\n");
  if (options?.addMigration) {
    writeFileSync(
      join(dir, "src/core/storage/migrations.ts"),
      "export const MIGRATIONS = [1, 2];\n",
    );
  }
  if (options?.bumpFormatRevision) {
    writeFileSync(
      join(dir, "src/core/storage/savedDataCompatibility.ts"),
      "export const PERSISTED_FORMAT_REVISION = 2;\n",
    );
  }
  for (const file of options?.goBackFiles ?? []) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), "export {};\n");
  }
  git(dir, ["add", "."]);
  git(dir, ["commit", "-m", "fix(updates): point fork at its own release source"]);
  const head = git(dir, ["rev-parse", "HEAD"]);
  return { dir, head };
}

describe("fork release guards and rollback resolution", () => {
  it("accepts only strict SemVer fork alpha versions at or above alpha.9001", () => {
    expect(() => validateForkVersion("0.8.19-alpha.9001")).not.toThrow();
    expect(() => validateForkVersion("0.9.0-alpha.10000")).not.toThrow();
    expect(() => validateForkVersion("0.8.19-alpha.09001")).toThrow(/strict SemVer/);
    expect(() => validateForkVersion("0.8.19-alpha.190")).toThrow(/alpha\.9001/);
    expect(() => validateForkVersion("0.8.19")).toThrow(/strict SemVer/);
    expect(() => validateForkVersion("v0.8.19-alpha.9001")).toThrow(/strict SemVer/);
  });

  it("refuses upstream release-source.json configurations", () => {
    expect(() =>
      validateForkReleaseSource({
        repository: "infinitary-labs/infinitary-apps",
        downloadBase: "https://downloads.getinfinitary.com/",
        releasePage: "https://getinfinitary.com/alpha-downloads/",
      }),
    ).toThrow(/upstream/);
    expect(() =>
      validateForkReleaseSource({
        repository: "doitdigital0495/infinitary-apps",
        downloadBase: "https://downloads.getinfinitary.com/",
        releasePage: "https://github.com/doitdigital0495/infinitary-apps/releases",
      }),
    ).toThrow(/upstream downloadBase/);
  });

  it("identifies saved-data schema and format-revision files without flagging non-migration stores or tests", () => {
    expect(isSavedDataSchemaPath("src/core/storage/migrations.ts")).toBe(true);
    expect(isSavedDataSchemaPath("src/core/storage/db.ts")).toBe(true);
    expect(isSavedDataSchemaPath("src/core/storage/knowledgeStore.ts")).toBe(true);
    expect(isSavedDataSchemaPath("src/core/storage/savedDataCompatibility.ts")).toBe(true);
    expect(isSavedDataSchemaPath("src/core/storage/cardMigrations.ts")).toBe(true);
    // The upstream steps are kept one file each, with their SQL inside.
    expect(isSavedDataSchemaPath("src/core/storage/migration-steps/upstream/010.ts")).toBe(true);
    expect(isSavedDataSchemaPath("src/core/storage/taskEventStore.ts")).toBe(false);
    expect(isSavedDataSchemaPath("src/core/storage/taskMigrations.test.ts")).toBe(false);
  });

  it("uses the previous published fork release rather than upstream tags or a newer draft", () => {
    const { dir, head } = initFixtureRepo();
    const resolved = resolveForkRelease({
      repo: dir,
      version: "0.8.19-alpha.9010",
      publishedTags: "v0.8.19-alpha.190 v0.8.19-alpha.9008",
      commit: head,
      existingTags: "v0.8.19-alpha.9009",
    });
    expect(resolved.version).toBe("0.8.19-alpha.9010");
    expect(resolved.tag).toBe("v0.8.19-alpha.9010");
    expect(resolved.rollbackTag).toBe("v0.8.19-alpha.9008");
    expect(resolved.rollbackVersion).toBe("0.8.19-alpha.9008");
    expect(resolved.rollbackCommit).toBe(git(dir, ["rev-parse", "v0.8.19-alpha.9008"]));
    expect(resolved.forkCommitCount).toBe(1);
    expect(resolved.forkCommits[0]).toContain("fix(updates): point fork at its own release source");
  });

  it("refuses fork-only saved-data migrations and persisted format-revision bumps", () => {
    const migrationFixture = initFixtureRepo({ addMigration: true });
    expect(() =>
      resolveForkRelease({
        repo: migrationFixture.dir,
        version: "0.8.19-alpha.9010",
        publishedTags: "v0.8.19-alpha.190 v0.8.19-alpha.9008",
        commit: migrationFixture.head,
      }),
    ).toThrow(/saved-data schema or migration files changed.*src\/core\/storage\/migrations\.ts/);

    const formatFixture = initFixtureRepo({ bumpFormatRevision: true });
    expect(() =>
      resolveForkRelease({
        repo: formatFixture.dir,
        version: "0.8.19-alpha.9010",
        publishedTags: "v0.8.19-alpha.190 v0.8.19-alpha.9008",
        commit: formatFixture.head,
      }),
    ).toThrow(
      /saved-data schema or migration files changed.*src\/core\/storage\/savedDataCompatibility\.ts/,
    );
  });

  // The goal: "a release with such changes can pass only when both exist and the captain said yes".
  describe("a release that changes saved data", () => {
    const build = (goBackFiles: readonly string[], savedDataYes?: string) => {
      const { dir, head } = initFixtureRepo({ addMigration: true, goBackFiles });
      return () =>
        resolveForkRelease({
          repo: dir,
          version: "0.8.19-alpha.9010",
          publishedTags: "v0.8.19-alpha.190 v0.8.19-alpha.9008",
          commit: head,
          savedDataYes,
        });
    };

    it("passes with the owner's yes for exactly this version over this rollback target, and records what changed", () => {
      const resolved = build(
        SAVED_DATA_GO_BACK_FILES,
        "0.8.19-alpha.9010 over 0.8.19-alpha.9008",
      )();
      expect(resolved.savedDataChanges).toEqual(["src/core/storage/migrations.ts"]);
    });

    it("refuses it without a yes, with a bare yes, and with one given for another release or rollback target", () => {
      for (const yes of [
        undefined,
        "",
        "yes",
        "true",
        "0.8.19-alpha.9010",
        "0.8.19-alpha.9009 over 0.8.19-alpha.9008",
        "0.8.19-alpha.9010 over 0.8.19-alpha.9006",
      ]) {
        expect(build(SAVED_DATA_GO_BACK_FILES, yes), String(yes)).toThrow(
          /saved-data schema or migration files changed.*give saved_data_yes as "0\.8\.19-alpha\.9010 over 0\.8\.19-alpha\.9008"/,
        );
      }
    });

    it("refuses it even with the yes when the copy, the way back or its proof is not in the build commit", () => {
      for (const missing of SAVED_DATA_GO_BACK_FILES) {
        expect(
          build(
            SAVED_DATA_GO_BACK_FILES.filter((file) => file !== missing),
            "0.8.19-alpha.9010 over 0.8.19-alpha.9008",
          ),
          missing,
        ).toThrow(`has no tested copy and way back: missing ${missing}.`);
      }
    });

    it("asks for files this repository holds", () => {
      expect(SAVED_DATA_GO_BACK_FILES.filter((file) => !existsSync(file))).toEqual([]);
    });
  });

  it("refuses commits not on main, pre-tooling commits, existing tags, and upstream release-source", () => {
    const { dir, head } = initFixtureRepo();
    expect(() =>
      resolveForkRelease({
        repo: dir,
        version: "0.8.19-alpha.9010",
        publishedTags: "v0.8.19-alpha.190 v0.8.19-alpha.9008",
        commit: head,
        existingTags: "v0.8.19-alpha.9010",
      }),
    ).toThrow(/already exists on the fork/);

    git(dir, ["checkout", "-b", "side-branch"]);
    writeFileSync(join(dir, "extra.txt"), "side\n");
    git(dir, ["add", "extra.txt"]);
    git(dir, ["commit", "-m", "chore: side branch commit"]);
    const sideHead = git(dir, ["rev-parse", "HEAD"]);
    expect(() =>
      resolveForkRelease({
        repo: dir,
        version: "0.8.19-alpha.9010",
        publishedTags: "v0.8.19-alpha.190 v0.8.19-alpha.9008",
        commit: sideHead,
        mainRef: "refs/heads/main",
      }),
    ).toThrow(/not reachable from refs\/heads\/main/);

    const preTooling = initFixtureRepo({ omitTooling: true });
    expect(() =>
      resolveForkRelease({
        repo: preTooling.dir,
        version: "0.8.19-alpha.9010",
        publishedTags: "v0.8.19-alpha.190 v0.8.19-alpha.9008",
        commit: preTooling.head,
      }),
    ).toThrow(/predates scripts\/fork-release\.ts/);

    const upstreamFixture = initFixtureRepo({ upstreamReleaseSource: true });
    expect(() =>
      resolveForkRelease({
        repo: upstreamFixture.dir,
        version: "0.8.19-alpha.9010",
        publishedTags: "v0.8.19-alpha.190 v0.8.19-alpha.9008",
        commit: upstreamFixture.head,
      }),
    ).toThrow(/upstream/);
  });

  it("refuses an unpublished rollback and a reused fork number under a different version core", () => {
    const { dir, head } = initFixtureRepo();
    const build = { repo: dir, commit: head, version: "0.9.0-alpha.9009" };
    expect(() => resolveForkRelease({ ...build, publishedTags: "v0.8.19-alpha.190" })).toThrow(
      /No published fork release/,
    );
    expect(() =>
      resolveForkRelease({
        ...build,
        publishedTags: "v0.8.19-alpha.9008",
        existingTags: "v0.8.19-alpha.9009",
      }),
    ).toThrow(/higher fork alpha number/);
  });
});
