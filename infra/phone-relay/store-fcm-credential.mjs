import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createFcmSender } from "./fcm.mjs";

// This exact recipient is run through Secrets on the service's own account; it never prints input or error details.
try {
  const value = process.env.MIKO_FCM_SERVICE_ACCOUNT;
  const project = process.argv[2];
  if (!value || !project) throw new Error("missing credential or project");
  const account = JSON.parse(value);
  if (account.project_id !== project) throw new Error("credential is for another project");
  createFcmSender(account);
  const directory = join(homedir(), ".config", "miko-phone-relay");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const scratch = mkdtempSync(join(directory, ".replace-"));
  try {
    const next = join(scratch, "firebase.json");
    writeFileSync(next, value, { mode: 0o400, flag: "wx" });
    renameSync(next, join(directory, "firebase.json"));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
} catch {
  process.stderr.write("The relay credential was not installed.\n");
  process.exitCode = 1;
}
