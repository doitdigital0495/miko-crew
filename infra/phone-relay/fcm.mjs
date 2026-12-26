import { createPrivateKey, sign } from "node:crypto";

const OAUTH = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const WAIT_MS = 4000;
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");

export function createFcmSender(account, { request = fetch, now = Date.now } = {}) {
  if (account?.type !== "service_account" || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(account.project_id) ||
    !/^[\w.-]+@[\w.-]+\.iam\.gserviceaccount\.com$/.test(account.client_email)) {
    throw new Error("A Firebase service account is required.");
  }
  const key = createPrivateKey(account.private_key);
  const messages = `https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`;
  let cached;
  let pending;

  const post = (url, headers, body) => request(url, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(WAIT_MS), headers, body,
  });

  async function exchange() {
    const issued = Math.floor(now() / 1000);
    const claims = { iss: account.client_email, aud: OAUTH, scope: SCOPE, iat: issued, exp: issued + 3600 };
    const unsigned = `${encode({ alg: "RS256", typ: "JWT" })}.${encode(claims)}`;
    const assertion = `${unsigned}.${sign("RSA-SHA256", Buffer.from(unsigned), key).toString("base64url")}`;
    const response = await post(OAUTH, { "content-type": "application/x-www-form-urlencoded" }, new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion,
    }));
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error("Google did not authorize the relay.");
    }
    const result = await response.json();
    if (typeof result.access_token !== "string" || !Number.isFinite(result.expires_in) || result.expires_in <= 0) {
      throw new Error("Google returned no access token.");
    }
    cached = { token: result.access_token, expires: now() + result.expires_in * 1000 };
    return cached;
  }

  function access() {
    if (cached && cached.expires - now() > 60_000) return cached;
    pending ??= exchange().finally(() => { pending = undefined; });
    return pending;
  }

  return async (message) => {
    try {
      const credential = await access();
      const response = await post(messages, {
        authorization: `Bearer ${credential.token}`, "content-type": "application/json",
      }, JSON.stringify({ message }));
      if (response.status === 401 && cached === credential) cached = undefined;
      if (response.status === 404) {
        const detail = await response.json();
        if (Array.isArray(detail?.error?.details) && detail.error.details.some((item) =>
          item["@type"] === "type.googleapis.com/google.firebase.fcm.v1.FcmError" && item.errorCode === "UNREGISTERED")) return 410;
        return 502;
      }
      await response.body?.cancel();
      return response.ok ? 204 : response.status === 429 ? 429 : 502;
    } catch {
      return 502;
    }
  };
}
