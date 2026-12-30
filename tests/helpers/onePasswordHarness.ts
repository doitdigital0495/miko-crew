import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { hostEnv } from "../../src/core/hostEnv";
import type { OnePasswordClient } from "../../src/core/integrations/providers/onepassword/client";
import {
  type StandInOnePasswordData,
  standInOnePasswordClient,
} from "../../src/core/integrations/providers/onepassword/client";
import type { OnePasswordDesktopState } from "../../src/core/integrations/providers/onepassword/desktopSupport";
import { onePasswordIntegration } from "../../src/core/integrations/providers/onepassword/onepasswordIntegration";
import type { IntegrationKeys } from "../../src/core/integrations/secrets";
import { ProtectedSecrets } from "../../src/core/secrets/protected";
import { SecretsSettings, type SecretsSettingsOptions } from "../../src/core/secrets/settings";
import { disposableCustody } from "./disposableCustody";
import { scratchDir } from "./scratchDirs";

/**
 * The 1Password connection over a real protected Secrets owner and the
 * file-backed stand-in client: what Settings and a linked use meet, with no
 * network and no 1Password app.
 */
export function onePasswordHarness(
  data: StandInOnePasswordData,
  options: {
    promptMs?: number;
    desktopState?: OnePasswordDesktopState;
    desktopClient?: (stand: OnePasswordClient) => OnePasswordClient;
    /** What the person answers each system confirmation; yes unless given. */
    confirm?: () => boolean;
    now?: () => number;
    isPaused?: () => boolean;
    raise?: SecretsSettingsOptions["raise"];
  } = {},
) {
  const dir = scratchDir("op-harness-");
  const fixture = join(dir, "standin-op.json");
  writeFileSync(fixture, JSON.stringify(data));
  const custody = disposableCustody();
  const controller = () =>
    new SecretsSettings({
      open: (initialize) =>
        ProtectedSecrets.open({
          dir: join(dir, "secrets"),
          custody,
          authentication: {
            available: async () => true,
            confirm: async () => options.confirm?.() ?? true,
          },
          environment: hostEnv,
          ...(options.now ? { now: options.now } : {}),
          initialize,
        }),
      raise: options.raise ?? (() => {}),
      withdraw: () => {},
      changed: () => {},
    });
  let secrets = controller();
  const keys: IntegrationKeys = {
    shown: () => true,
    reference: (label) => secrets.reference(label),
    keepHidden: (input) => secrets.keepHidden(input),
    programKeys: () => secrets.programKeys(),
    forgetHidden: (ref) => secrets.forgetHidden(ref),
    registerBroker: (broker) => secrets.registerBroker(broker),
    use: (input) => secrets.use(input),
  };
  const desktop = standInOnePasswordClient(fixture, "desktop");
  const binding = onePasswordIntegration({
    root: join(dir, "integrations"),
    keys,
    client: standInOnePasswordClient(fixture),
    desktopClient: options.desktopClient?.(desktop) ?? desktop,
    computerName: () => "Test Workstation",
    desktopState: () => options.desktopState ?? "available",
    ...(options.promptMs !== undefined ? { promptMs: options.promptMs } : {}),
    ...(options.isPaused ? { isPaused: options.isPaused } : {}),
    connectionRef: () => "c-op-test-1",
    forgetLinks: (connection) => secrets.forgetLinksForConnection(connection),
    changed: () => {},
  });
  const joinOnePassword = () => {
    secrets.registerLinkedSource(binding.linkedSource);
    secrets.setLinkedTargetResolver(async (target) => ({
      source: "onepassword",
      ...(await binding.verifyTarget(target)),
    }));
  };
  joinOnePassword();
  return {
    binding,
    /** The controller as it stands: a restart replaces it. */
    get secrets() {
      return secrets;
    },
    dir,
    fixture,
    /** The app starts again over the same saved Secrets. */
    restart: async () => {
      secrets = controller();
      joinOnePassword();
      await secrets.view();
    },
  };
}
