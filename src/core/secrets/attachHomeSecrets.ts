import { startHomeSignIns } from "../forge/signInValues";
import type { HostCapabilities } from "../host";
import type { OnePasswordBinding } from "../integrations/providers/onepassword/onepasswordIntegration";
import type { lateSecretKeys } from "./lateSecretKeys";
import type { SecretsSettings } from "./settings";

/** What read a key before Secrets was built reads it from Secrets from here on, and keys kept elsewhere move in. */
export function attachHomeSecrets({
  secrets,
  secretKeys,
  onepassword,
  moveIntegrationKeys,
  moveDecisionKeys,
  nativeStore,
  forgeSignIns,
  integrationKeys,
  paused,
}: {
  secrets: SecretsSettings;
  secretKeys: Pick<ReturnType<typeof lateSecretKeys>, "attach">;
  onepassword: Pick<OnePasswordBinding, "linkedSource" | "status" | "verifyTarget">;
  moveIntegrationKeys: () => Promise<void>;
  moveDecisionKeys: () => Promise<void>;
  nativeStore: Pick<NonNullable<HostCapabilities["secrets"]>, "standbyLock"> | undefined;
  forgeSignIns: Parameters<typeof startHomeSignIns>[0];
  integrationKeys: Parameters<typeof startHomeSignIns>[1];
  paused: boolean;
}): void {
  secretKeys.attach(secrets);
  secrets.registerLinkedSource(onepassword.linkedSource);
  secrets.setOnePasswordConnected(() => onepassword.status().connected);
  secrets.setLinkedTargetResolver(async (target) => {
    const verified = await onepassword.verifyTarget(target);
    return { source: "onepassword", ...verified };
  });
  // The keys an earlier version kept outside Secrets, a Google sign-in's, an
  // MCP server's or a decision model's, move into it now, and the integration
  // keys an earlier run was still ending leave it.
  void moveIntegrationKeys();
  void moveDecisionKeys();
  // Each sign-in where projects live keeps its token in Secrets from now on,
  // and one an earlier version kept in its own file moves in at an unpaused
  // start (`startHomeSignIns` says why a paused one waits). With no native
  // store each file keeps its own token (docs/forge.md, "Where a sign-in is kept").
  if (nativeStore) startHomeSignIns(forgeSignIns, integrationKeys, nativeStore.standbyLock, paused);
}
