import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { folderMounts } from "../folderMounts";

/** A volume mounted inside container storage is never entered or changed (INA-415). */
describe.runIf(process.platform === "linux")("whether a mount lies at or below a folder", () => {
  it("reads it from the system's own table", async () => {
    // Every Linux system mounts its terminals at /dev/pts.
    expect(await folderMounts("/dev")).toBe("mounted");
    expect(await folderMounts("/dev/pts")).toBe("mounted");
    expect(await folderMounts(scratchDir("miko-crew-no-mount-"))).toBe("none");
  });
});
