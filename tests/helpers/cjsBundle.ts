import { dirname } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * The esbuild `define` a one-file CommonJS bundle of the app's modules needs.
 * CommonJS leaves `import.meta` empty, and app modules make their
 * `require` from it as they load (src/core/plainFs.ts), so the bundle would
 * throw before its first line ran. A bundle with a test helper in it also joins
 * paths from `import.meta.dirname` as it loads (scratchDirs.ts). Both name the
 * bundle's own file, which an ES module build would have given.
 */
export function importMetaOf(outfile: string): Record<string, string> {
  return {
    "import.meta.url": JSON.stringify(pathToFileURL(outfile).href),
    "import.meta.dirname": JSON.stringify(dirname(outfile)),
  };
}
