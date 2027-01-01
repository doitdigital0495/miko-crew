import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";

// INA-565: Secrets gives the recipient a read-only script copy without its siblings.
test("the isolated Secrets receipt stores its input under the relay home", () => {
  const scratch = mkdtempSync(join(tmpdir(), "miko-fcm-receipt-"));
  try {
    const inputs = join(scratch, "protected-inputs");
    const home = join(scratch, "home");
    mkdirSync(inputs, { mode: 0o700 });
    mkdirSync(home, { mode: 0o700 });
    const script = join(inputs, "store-fcm-credential.mjs");
    copyFileSync(new URL("./store-fcm-credential.mjs", import.meta.url), script);
    chmodSync(script, 0o400);
    const project = "miko-receipt-fixture";
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const credential = JSON.stringify({
      type: "service_account",
      project_id: project,
      client_email: `miko-relay@${project}.iam.gserviceaccount.com`,
      private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
    });
    const run = spawnSync("/usr/bin/env", ["node", relative(scratch, script), project], {
      cwd: scratch, encoding: "utf8", timeout: 10000,
      env: { HOME: home, PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, MIKO_FCM_SERVICE_ACCOUNT: credential },
    });
    assert.ifError(run.error);
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout, "");
    assert.equal(run.stderr, "");
    const kept = join(home, ".config", "miko-phone-relay", "firebase.json");
    assert.equal(statSync(kept).mode & 0o777, 0o400);
    assert.ok(readFileSync(kept, "utf8") === credential, "The receipt must keep the original input bytes.");
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
