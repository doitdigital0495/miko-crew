import { expect, it } from "vitest";
import { unlistedAddresses } from "../scripts/own-addresses.ts";

it("blocks a removed upstream diagnostics address from app and installer inputs without blocking weekly sync", () => {
  expect(
    unlistedAddresses(
      "src/core/telemetry.ts",
      'const fallback = "https://diagnostics.getinfinitary.com";',
    ),
  ).toEqual(["diagnostics.getinfinitary.com"]);
  expect(
    unlistedAddresses(
      "packaging/release-source.json",
      '{"downloadBase":"https://downloads.getinfinitary.com/"}',
    ),
  ).toEqual(["downloads.getinfinitary.com"]);
  const fetchMain = "Fetch https://github.com/infinitary-labs/infinitary-apps.";
  expect(unlistedAddresses(".infinitary/rules/upstream-sync.md", fetchMain)).toEqual([]);
  expect(unlistedAddresses(".github/workflows/fork-release.yml", fetchMain)).toEqual([
    "infinitary-labs/infinitary-apps",
  ]);
});
