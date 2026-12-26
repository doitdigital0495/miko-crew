import { strict as assert } from "node:assert";
import { generateKeyPairSync, randomBytes, verify } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createFcmSender } from "./fcm.mjs";
import { createRelay, openState } from "./relay.mjs";

// INA-553, Android alerts: the private relay follows the FCM wire contract and keeps grants and letters across restarts.
test("an FCM grant is out of band and both it and the mailbox survive a restart", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "miko-relay-test-"));
  const time = Date.UTC(2026, 11, 23);
  let now = time;
  const sent = [];
  const events = [];
  let release;
  const start = async () => {
    const state = openState(join(scratch, "state.sqlite"));
    const server = createRelay({ state, send: async (message) => { sent.push(message); return 204; },
      log: (event) => events.push(event), now: () => now });
    release = async () => {
      await new Promise((resolve) => server.close(resolve));
      state.close();
      release = undefined;
    };
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    return (op, body) => fetch(`http://127.0.0.1:${server.address().port}/v1/${op}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
  };
  try {
    let post = await start();
    const phone = { token: `fBHQAi6fQAScRZk4tD9U9e:APA91b${randomBytes(72).toString("base64url")}`,
      environment: "production", service: "fcm" };
    const registration = await post("register", phone);
    assert.equal(registration.status, 202);
    assert.equal(await registration.text(), "");
    const grant = sent[0].data.grant;
    assert.match(grant, /^1800576000\.[A-Za-z0-9_-]{43}$/);
    assert.deepEqual(sent[0], { token: phone.token, data: { grant, v: "1" }, android: { priority: "NORMAL", ttl: "600s" } });

    const sealed = randomBytes(64).toString("base64url");
    const credentials = { ...phone, grant, sealed };
    const box = randomBytes(32).toString("base64url");
    assert.equal((await post("letter/read", { box })).status, 204);
    assert.equal((await post("letter", { ...credentials, box })).status, 204);
    assert.equal((await post("letter", { ...credentials, box })).status, 429);
    assert.equal((await post("push", credentials)).status, 204);
    assert.equal((await post("withdraw", credentials)).status, 204);
    assert.deepEqual(sent.slice(1).map(({ data, android }) => ({ data, android })), [
      { data: { sealed, v: "1" }, android: { priority: "HIGH", ttl: "86400s" } },
      { data: { sealed, v: "1" }, android: { priority: "NORMAL", ttl: "86400s" } },
    ]);
    assert.equal((await post("register", { ...phone, service: "apns" })).status, 400);
    assert.equal((await post("push", { ...credentials, token: `${phone.token}x` })).status, 403);
    assert.equal((await post("push", { ...credentials, sealed: "A".repeat(4100) })).status, 413);
    assert.equal(sent.length, 3);

    await release();
    post = await start();
    assert.deepEqual(await (await post("letter/read", { box })).json(), { sealed });
    assert.equal((await post("push", credentials)).status, 204);
    assert.deepEqual(sent[3], sent[1]);
    now = Number(grant.slice(0, 10)) * 1000;
    assert.equal((await post("push", credentials)).status, 403);
    assert.equal(sent.length, 4);
    assert.deepEqual(events.at(-1), { event: "relay_request", operation: "push", status: 403 });
    assert.ok(events.every((event) => Object.keys(event).sort().join() === "event,operation,status"));
  } finally {
    await release?.();
    rmSync(scratch, { recursive: true, force: true });
  }
});

// INA-553 requires FCM HTTP v1 on the owner's project; this observes the signed OAuth request and the provider response boundary.
test("FCM HTTP v1 sends only to the configured project and distinguishes unregistered addresses", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const clientEmail = "miko-notify@miko-lab-test.iam.gserviceaccount.com";
  const time = Date.UTC(2026, 11, 23);
  let exchanges = 0;
  const replies = [new Response(JSON.stringify({ name: "projects/miko-lab-test/messages/1" })),
    new Response(JSON.stringify({ error: { details: [{ "@type": "type.googleapis.com/google.firebase.fcm.v1.FcmError", errorCode: "UNREGISTERED" }] } }), { status: 404 }),
    new Response(JSON.stringify({ error: { status: "NOT_FOUND" } }), { status: 404 }),
    new Response(null, { status: 429 })];
  const message = { token: "fBHQAi6fQAScRZk4tD9U9e:APA91b", data: { v: "1", sealed: "YWJjZA" }, android: { priority: "HIGH", ttl: "86400s" } };
  const send = createFcmSender({ type: "service_account", project_id: "miko-lab-test", client_email: clientEmail,
    private_key: privateKey.export({ type: "pkcs8", format: "pem" }) }, {
    now: () => time,
    request: async (url, options) => {
      if (url === "https://oauth2.googleapis.com/token") {
        exchanges++;
        assert.equal(options.body.get("grant_type"), "urn:ietf:params:oauth:grant-type:jwt-bearer");
        const [header, claims, signature] = options.body.get("assertion").split(".");
        assert.deepEqual(JSON.parse(Buffer.from(claims, "base64url").toString()), {
          iss: clientEmail, aud: url, scope: "https://www.googleapis.com/auth/firebase.messaging", iat: 1797984000, exp: 1797987600,
        });
        assert.equal(verify("RSA-SHA256", Buffer.from(`${header}.${claims}`), publicKey, Buffer.from(signature, "base64url")), true);
        return new Response(JSON.stringify({ access_token: "disposable-bearer", expires_in: 3600 }));
      }
      assert.equal(url, "https://fcm.googleapis.com/v1/projects/miko-lab-test/messages:send");
      assert.equal(options.redirect, "error");
      assert.equal(options.headers.authorization, "Bearer disposable-bearer");
      assert.deepEqual(JSON.parse(options.body), { message });
      return replies.shift();
    },
  });
  assert.equal(await send(message), 204);
  assert.equal(await send(message), 410);
  assert.equal(await send(message), 502);
  assert.equal(await send(message), 429);
  assert.equal(exchanges, 1);
  assert.equal(replies.length, 0);
});
