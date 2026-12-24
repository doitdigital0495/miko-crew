import { appToolNameFor } from "@shared/codeNames";
import type { HookRun } from "@shared/hooks";
import { CLAUDE_SEAT_TOOL_PREFIX } from "../storage/sessionReader";
import { clientHookKey } from "./claudePermissionMode";

/**
 * A Claude crewmate's hooks with each organization's hook the client's own
 * managed tier already runs left out (docs/hooks.md, "An organization's
 * hooks"): the same command never gates one call twice. One the policy
 * wrote in a way Miko Crew refuses stays, since its refusal is the stop, and
 * so does one whose matcher names the app's tools as an older version did:
 * the client reads it by today's name and never runs it for them.
 */
export function clientRunsOnce(
  runs: () => readonly HookRun[],
  clientHooks: readonly string[] | undefined,
): () => readonly HookRun[] {
  if (!clientHooks || clientHooks.length === 0) return runs;
  const held = new Set(clientHooks);
  return () =>
    runs().filter(
      (hook) =>
        !hook.organization ||
        hook.refuse !== undefined ||
        appToolNameFor(hook.matcher, CLAUDE_SEAT_TOOL_PREFIX) !== CLAUDE_SEAT_TOOL_PREFIX ||
        !held.has(
          clientHookKey(
            hook.event,
            hook.matcher,
            hook.parts.map((part) => (typeof part === "string" ? part : "")).join(""),
          ),
        ),
    );
}
