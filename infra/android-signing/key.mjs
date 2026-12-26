import { mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const dir = join(homedir(), ".config", "miko-android-signing");
const kept = join(dir, "key.json");
const [command, apksigner, input, output] = process.argv.slice(2);

function parse(text) {
  const { pkcs12, password } = JSON.parse(text);
  if (typeof pkcs12 !== "string" || !pkcs12.length || !/^[A-Za-z0-9+/]+={0,2}$/.test(pkcs12) ||
      typeof password !== "string" || !password.length || /[\u0000\r\n]/.test(password)) {
    throw new Error("invalid credential");
  }
  return { pkcs12, password };
}

try {
  if (process.env.GITHUB_ACTIONS === "true") throw new Error("offline signer only");
  process.umask(0o077);
  if (command === "store") {
    // Secrets sends the bundle only to this recipient, as an environment value.
    const key = parse(process.env.MIKO_ANDROID_SIGNING_KEY);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const scratch = mkdtempSync(join(dir, ".replace-"));
    try {
      const next = join(scratch, "key.json");
      writeFileSync(next, JSON.stringify(key), { mode: 0o400, flag: "wx" });
      renameSync(next, kept);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  } else if (command === "sign" && apksigner && input && output) {
    const { pkcs12, password } = parse(readFileSync(kept, "utf8"));
    const scratch = mkdtempSync(join(tmpdir(), "miko-android-sign-"));
    try {
      const store = join(scratch, "release.p12");
      writeFileSync(store, Buffer.from(pkcs12, "base64"), { mode: 0o400, flag: "wx" });
      const args = ["sign", "--ks", store, "--ks-type", "PKCS12", "--ks-key-alias", "release",
        "--ks-pass", "env:MIKO_APKSIGNER_PASS", "--key-pass", "env:MIKO_APKSIGNER_PASS",
        "--v1-signing-enabled", "false", "--v4-signing-enabled", "false", "--out", output, input];
      const result = spawnSync(apksigner, args, { env: { ...process.env, MIKO_APKSIGNER_PASS: password }, stdio: "ignore" });
      if (result.status !== 0) throw new Error("signing failed");
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  } else {
    throw new Error("unknown operation");
  }
} catch {
  process.stderr.write("The Android signing operation did not complete.\n");
  process.exitCode = 1;
}
