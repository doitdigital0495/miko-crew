import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { hostEnv } from "../hostEnv";
import { hostPlatform } from "../platform";
import { atUtilityQos } from "../utilityQos";

const execFileAsync = promisify(execFile);

/**
 * Rootless Docker and Podman run a container's users under spare user ids
 * lent to this account (`/etc/subuid`), so folders those users made belong
 * to ids this account may neither open nor empty. The way back needs no
 * administrator: in a user namespace that maps the lent ids, this account is
 * root over them. Only folders change owner: emptying one asks nothing of
 * its files, and a file can be a hard link whose other name lies elsewhere.
 * It enters every folder below, mounts included, so `folderMounts` goes first.
 *
 * Needs util-linux 2.38 or later and `newuidmap`. Never throws: what could
 * not be taken back is still another account's when the caller looks again.
 */
export async function takeBackFolders(folder: string): Promise<void> {
  if (hostPlatform() !== "linux") return;
  const command = atUtilityQos("unshare", [
    "--map-root-user",
    "--map-auto",
    "--",
    ...["find", folder, "-type", "d", "!", "-uid", "0", "-exec", "chown", "-fh", "0", "{}", "+"],
  ]);
  try {
    await execFileAsync(command.file, command.args, { env: hostEnv() });
  } catch (caught) {
    const said = (caught as { stderr?: string }).stderr?.trim().split("\n")[0];
    console.warn(
      `[tasks] could not take back every container folder in ${folder}:`,
      said ?? caught,
    );
  }
}
