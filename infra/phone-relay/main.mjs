import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createFcmSender } from "./fcm.mjs";
import { createRelay, openState } from "./relay.mjs";

const log = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);
const { STATE_DIRECTORY, CREDENTIALS_DIRECTORY } = process.env;
try {
  if (!STATE_DIRECTORY || !CREDENTIALS_DIRECTORY) throw new Error("relay directories not set");
  process.umask(0o077);
  const account = JSON.parse(readFileSync(join(CREDENTIALS_DIRECTORY, "firebase.json"), "utf8"));
  const send = createFcmSender(account);
  const state = openState(join(STATE_DIRECTORY, "relay.sqlite"));
  const server = createRelay({ state, send, log });
  server.on("error", () => { log({ event: "relay_start_failed" }); process.exitCode = 1; state.close(); });
  server.listen(48112, "127.0.0.1", () => log({ event: "relay_started" }));
  process.once("SIGTERM", () => server.close(() => state.close()));
} catch {
  log({ event: "relay_start_failed" });
  process.exitCode = 1;
}
