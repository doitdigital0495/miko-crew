// The package test container cannot reach the tailnet. Serve the selected
// published fork assets under the home feed's name without contacting upstream.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:https";
import { Readable } from "node:stream";
import { BRAND_REPOSITORY } from "../src/shared/brand.ts";

const [certificate, key, log, ready, tag] = process.argv.slice(2);
const releaseTag = /^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)-alpha\.(?:[1-9]\d*)$/;
if (!certificate || !key || !log || !ready || !tag || !releaseTag.test(tag)) {
  throw new Error("usage: release-source-stand-in.mjs <certificate> <key> <log> <ready file> <published fork tag>");
}
const origin = `https://github.com/${BRAND_REPOSITORY}/releases/download/${tag}/`;
const report = (line) => appendFileSync(log, `${JSON.stringify(line)}\n`);
const server = createServer({ cert: readFileSync(certificate), key: readFileSync(key) }, async (request, response) => {
  const { method, url: path } = request;
  const asset = path === "/feeds/infinitary-builds.json" ? "infinitary-builds.json" :
    /^\/releases\/(v[\w.-]+)\/([\w.-]+)$/.exec(path ?? "");
  const reply = (status) => {
    report({ method, path, status });
    response.writeHead(status).end();
  };
  if (method !== "GET" && method !== "HEAD") return reply(405);
  if (Array.isArray(asset) && asset[1] !== tag) return reply(404);
  const name = typeof asset === "string" ? asset : asset?.[2];
  if (!name || name === "." || name === "..") return reply(404);
  try {
    // The fork publishes a sums manifest, not separate GitHub asset sidecars.
    if (name.endsWith(".sha256")) {
      const sums = await fetch(`${origin}SHA256SUMS`, { signal: AbortSignal.timeout(60_000) });
      if (!sums.ok) return reply(502);
      const line = (await sums.text()).split("\n").find((row) => row.slice(66) === name.slice(0, -7));
      if (!line || !/^[a-f0-9]{64}  /.test(line)) return reply(404);
      report({ method, path, status: 200 });
      response.writeHead(200).end(method === "HEAD" ? undefined : `${line}\n`);
      return;
    }
    const result = await fetch(new URL(name, origin), { method, signal: AbortSignal.timeout(60_000) });
    report({ method, path, status: result.status });
    response.writeHead(result.status);
    if (!result.body) response.end();
    else Readable.fromWeb(result.body).on("error", () => response.destroy()).pipe(response);
  } catch (error) {
    report({ method, path, error: error.message });
    if (response.headersSent) response.destroy();
    else response.writeHead(502).end();
  }
});
server.on("tlsClientError", (error) => report({ tls: error.code ?? error.message }));
server.listen(443, "127.0.0.1", () => {
  report({ relays: origin });
  writeFileSync(ready, `${process.pid}\n`);
});
process.on("SIGTERM", () => {
  server.closeAllConnections();
  server.close();
});
