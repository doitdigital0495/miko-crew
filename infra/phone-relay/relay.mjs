import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";

const DAY = 86_400_000;
const MAX_LETTERS = 10_000;
const MAX_REQUEST = 8192;
const TOKEN = /^[A-Za-z0-9_:-]{64,512}$/;
const KEY = /^[A-Za-z0-9_-]{43}$/;
const SEALED = /^[A-Za-z0-9_-]+$/;
const GRANT = /^(\d{10})\.([A-Za-z0-9_-]{43})$/;
const ROUTES = new Map([
  ["/v1/register", "register"],
  ["/v1/push", "push"],
  ["/v1/withdraw", "withdraw"],
  ["/v1/letter", "letter"],
  ["/v1/letter/read", "read"],
]);

export function openState(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS relay_key (id INTEGER PRIMARY KEY CHECK(id = 1), key BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS letters (box TEXT PRIMARY KEY, sealed TEXT NOT NULL, expires INTEGER NOT NULL, written INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS letters_expiry ON letters(expires);
  `);
  db.prepare("INSERT OR IGNORE INTO relay_key VALUES (1, ?)").run(randomBytes(32));
  const key = Buffer.from(db.prepare("SELECT key FROM relay_key WHERE id = 1").get().key);
  const purge = db.prepare("DELETE FROM letters WHERE expires <= ?");
  const read = db.prepare("SELECT sealed FROM letters WHERE box = ? AND expires > ?");
  const write = db.prepare(`
    INSERT INTO letters (box, sealed, expires, written)
    SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM letters) < ? OR EXISTS(SELECT 1 FROM letters WHERE box = ?)
    ON CONFLICT(box) DO UPDATE SET sealed = excluded.sealed, expires = excluded.expires, written = excluded.written
    WHERE excluded.written >= letters.written + 1000
  `);
  return {
    key,
    read: (box, now) => read.get(box, now)?.sealed,
    write(box, sealed, now) {
      purge.run(now);
      return write.run(box, sealed, now + 60 * DAY, now, MAX_LETTERS, box).changes === 1;
    },
    close: () => db.close(),
  };
}

const hasShape = (value, required) =>
  value !== null && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).length === required.length && required.every((name) => Object.hasOwn(value, name));
const matches = (value, pattern) => typeof value === "string" && pattern.test(value);
const pushData = (key, value, priority, ttl) => ({ data: { [key]: value, v: "1" }, android: { priority, ttl } });

class RequestError extends Error {}

async function requestBody(req) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] ?? "")) throw new RequestError("415");
  if (Number(req.headers["content-length"]) > MAX_REQUEST) throw new RequestError("413");
  let length = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > MAX_REQUEST) throw new RequestError("413");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new RequestError("400");
  }
}

export function createRelay({ state, send, log, now = Date.now }) {
  function signature(token, expiry) {
    return createHmac("sha256", state.key).update(`fcm production ${expiry} ${token}`).digest("base64url");
  }
  function canSend(token, grant) {
    const parsed = typeof grant === "string" ? GRANT.exec(grant) : null;
    if (!parsed || Number(parsed[1]) <= Math.floor(now() / 1000)) return false;
    return timingSafeEqual(Buffer.from(parsed[2]), Buffer.from(signature(token, parsed[1])));
  }
  async function answer(operation, value) {
    if (operation === "read") {
      if (!hasShape(value, ["box"]) || !matches(value.box, KEY)) return [400];
      const sealed = state.read(value.box, now());
      return sealed ? [200, { sealed }] : [204];
    }
    const fields = ["token", "environment", "service"];
    if (operation !== "register") fields.push("grant", "sealed");
    if (operation === "letter") fields.push("box");
    if (!hasShape(value, fields) || value.service !== "fcm" || value.environment !== "production" || !matches(value.token, TOKEN)) {
      return [400];
    }
    if (operation === "register") {
      const expiry = Math.floor((now() + 30 * DAY) / 1000);
      const grant = `${expiry}.${signature(value.token, expiry)}`;
      const status = await send({ token: value.token, ...pushData("grant", grant, "NORMAL", "600s") });
      return [status === 204 ? 202 : status];
    }
    if (!canSend(value.token, value.grant)) return [403];
    if (!matches(value.sealed, SEALED)) return [400];
    if (operation === "letter") {
      if (!matches(value.box, KEY)) return [400];
      if (Number(value.grant.slice(0, 10)) * 1000 - now() < 60_000) return [403];
      if (value.sealed.length > 1024) return [413];
      return [state.write(value.box, value.sealed, now()) ? 204 : 429];
    }
    const message = pushData("sealed", value.sealed, operation === "push" ? "HIGH" : "NORMAL", "86400s");
    if (Buffer.byteLength(JSON.stringify(message.data)) > 4096) return [413];
    return [await send({ token: value.token, ...message })];
  }

  let minute = -1;
  let requests = 0;
  let active = 0;
  return createServer({ headersTimeout: 5000, requestTimeout: 10_000, keepAliveTimeout: 3000 }, async (req, res) => {
    const op = ROUTES.get(req.url);
    let status;
    let body;
    if (!op || req.method !== "POST") status = op ? 405 : 404;
    else {
      const currentMinute = Math.floor(now() / 60_000);
      if (currentMinute !== minute) { minute = currentMinute; requests = 0; }
      if (active >= 16 || requests >= 120) status = 429;
      else {
        requests++;
        active++;
        try {
          [status, body] = await answer(op, await requestBody(req));
        } catch (error) {
          status = error instanceof RequestError ? Number(error.message) : 503;
        } finally {
          active--;
        }
      }
    }
    if (!req.complete) {
      res.setHeader("connection", "close");
      req.resume();
    }
    res.setHeader("cache-control", "no-store");
    if (body !== undefined) res.setHeader("content-type", "application/json");
    res.writeHead(status).end(body === undefined ? undefined : JSON.stringify(body));
    log({ event: "relay_request", operation: op ?? "unknown", status });
  });
}
