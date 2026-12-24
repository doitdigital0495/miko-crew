import type { HookRun } from "@shared/hooks";
import { coversName } from "../hooks/hookWire";
import { clientHookKey } from "./claudePermissionMode";

/**
 * Whether Claude's client already runs an organization's hook at a call,
 * from its own managed tier (docs/hooks.md, "An organization's hooks"): the
 * same command never gates one call twice. One the policy wrote in a way
 * Miko Crew refuses never counts, since its refusal is the stop. The client
 * knows the app's tools by today's name alone, so a call the matcher covers
 * only by an older name is the gate's.
 */
export function clientRunsHook(
  clientHooks: readonly string[] | undefined,
): (hook: HookRun, tool: string) => boolean {
  const held = new Set(clientHooks);
  return (hook, tool) =>
    hook.organization === true &&
    hook.refuse === undefined &&
    held.has(
      clientHookKey(
        hook.event,
        hook.matcher,
        hook.parts.map((part) => (typeof part === "string" ? part : "")).join(""),
      ),
    ) &&
    coversName(hook.matcher, tool);
}
