import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import type { PanelReadName } from "@shared/personal/contracts";
import type { PersonalError } from "@shared/personal/manifest";
import { PANEL_READ_NAMES } from "@shared/personal/panelReadNames";
import { PersonalCompileError } from "./compiler";
import { errorText } from "./errorText";

// What `PersonalExtensions` (./personalExtensions.ts) asks of a panel's files and names.

export async function walkSourceStats(dir: string, rel: string, parts: string[]): Promise<void> {
  let entries: import("node:fs").Dirent[];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const path = join(dir, entry.name);
    const child = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) await walkSourceStats(path, child, parts);
    else if (entry.isFile()) {
      try {
        const info = await stat(path);
        parts.push(`${child}:${info.mtimeMs}:${info.size}`);
      } catch {
        // The file left between readdir and stat; skip it.
      }
    }
  }
}

export function isPanelRead(name: string): name is PanelReadName {
  return (PANEL_READ_NAMES as readonly string[]).includes(name);
}

export function compileError(
  stage: "panel" | "server",
  id: string,
  entry: string,
  error: unknown,
): PersonalError {
  if (error instanceof PersonalCompileError) return { stage, message: error.message };
  return { stage, message: `${id}/${entry}: ${errorText(error)}` };
}

export async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}
