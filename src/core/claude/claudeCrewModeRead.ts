import type { ClaudeCrewMode } from "@shared/claudeCrewMode";
import { readClaudeWorkSettings } from "./claudeAccess";
import { claudeCrewMode } from "./claudePermissionMode";

/** What Claude's work settings on this computer allow the crew and the first mate, null when they cannot be read. */
export async function readClaudeCrewMode(
  resolve?: Parameters<typeof readClaudeWorkSettings>[0],
): Promise<ClaudeCrewMode | null> {
  const read = await readClaudeWorkSettings(resolve).catch(() => undefined);
  return read ? claudeCrewMode(read) : null;
}
