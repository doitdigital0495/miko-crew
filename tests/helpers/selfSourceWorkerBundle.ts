import { join, resolve } from "node:path";
import { build } from "vite";
import { scratchDir } from "./scratchDirs";

/**
 * A test-only bundle of the source check's real worker entry
 * (src/core/selfSource/selfSourceWorker.ts), so a test runs the real thread:
 * Node's type stripping does not resolve the source's own imports. It inlines
 * Zod, which the shipping build leaves to load from the app's own modules, so
 * it does not show that the packaged worker can load it.
 *
 * Call it in a `beforeAll` with 60 s, never inside a test: Vite's cold start
 * alone has passed a test's 5 s on the Linux check.
 */
export async function bundleSelfSourceWorker(): Promise<string> {
  const root = resolve(__dirname, "../..");
  const outDir = scratchDir("miko-crew-self-source-worker-");
  await build({
    configFile: false,
    logLevel: "silent",
    root,
    resolve: { alias: { "@shared": resolve(root, "src/shared") } },
    ssr: { noExternal: true, target: "node" },
    build: {
      ssr: resolve(root, "src/core/selfSource/selfSourceWorker.ts"),
      outDir,
      emptyOutDir: false,
      minify: false,
      target: "node24",
      rollupOptions: { output: { format: "es", entryFileNames: "selfSourceWorker.js" } },
    },
  });
  return join(outDir, "selfSourceWorker.js");
}
