import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PublishedBuilds } from "../src/core/devices/publishedBuilds";
import { publicBuildsUrl } from "../src/core/update/releaseSource";
import { createUpdateChecker } from "../src/core/update/updateChecker";
import { scratchDir } from "./helpers/scratchDirs";

function unreachableFeed() {
  const requests: string[] = [];
  const fetchImpl: typeof fetch = async (input) => {
    requests.push(String(input));
    throw new TypeError("DNS name could not be resolved");
  };
  return { requests, fetchImpl };
}

// The fork cutover makes a failed owned-feed read final, including on a computer that is joining.
describe("unreachable owned release feed", () => {
  it("leaves the Linux update unavailable and never contacts another source", async () => {
    const { requests, fetchImpl } = unreachableFeed();
    const checker = createUpdateChecker({
      currentVersion: "0.8.19-alpha.9008",
      channel: () => "alpha",
      linux: { chip: "x64", package: "deb" },
      fetchImpl,
      openExternal: () => {},
    });
    expect(await checker.getStatus()).toMatchObject({
      latestVersion: null,
      updateAvailable: false,
      releaseUrl: null,
    });
    expect(requests).toEqual([publicBuildsUrl]);
  });

  it.each([undefined, publicBuildsUrl])(
    "reports a paired-computer download failure without falling back (override %s)",
    async (buildsUrl) => {
      const { requests, fetchImpl } = unreachableFeed();
      const published = new PublishedBuilds({
        version: "0.8.19-alpha.9008",
        dir: join(scratchDir("infinitary-source-exact-"), "builds"),
        fetchImpl,
        ...(buildsUrl ? { buildsUrl } : {}),
      });
      await expect(
        published.downloadFor({ system: "linux", chip: "x64", kind: "deb" }),
      ).rejects.toMatchObject({ reason: "unreachable" });
      expect(requests).toEqual([publicBuildsUrl]);
    },
  );
});
