import * as m from "@shared/i18n/messages.generated";
import type { SecretsView } from "@shared/secrets";
import { hideKeys } from "../keyFormats";
import type { Authority } from "./authority";
import type { SecretAuthorityChanges } from "./authorityChanges";
import type { VaultBrowser } from "./linkedSource";

/**
 * The vaults the person may share with the crew's search, and the ones they
 * chose; absent while no service account is connected, so no tick is drawn.
 * A choice saved for an earlier connection counts as none.
 */
export function crewVaultsView(
  browser: VaultBrowser | undefined,
  authority: Authority | undefined,
  readOnly: string | undefined,
): Pick<SecretsView, "crewVaults"> {
  const connection = browser?.connection();
  if (!browser || !connection) return {};
  const chosen =
    authority?.crewVaults?.connection === connection ? authority.crewVaults.vaults : undefined;
  return {
    crewVaults: {
      vaults: browser.vaults().map(({ id, name }) => ({ id, name: hideKeys(name) })),
      ...(chosen ? { chosen } : {}),
      ...(readOnly === undefined ? {} : { readOnly }),
    },
  };
}

/** A window's `crew-vaults`, saved under fresh confirmation; the sentence says what happened. */
export async function changeCrewVaults(
  owner: Parameters<SecretAuthorityChanges["setCrewVaults"]>[0],
  changes: SecretAuthorityChanges,
  browser: VaultBrowser | undefined,
  wanted: readonly string[],
): Promise<string> {
  const connection = browser?.connection();
  if (!browser || !connection) return m.secretsVaultsUnchanged();
  // Only vaults the connection names count, so a window cannot share one it invented.
  const picked = browser.vaults().filter(({ id }) => wanted.includes(id));
  if (picked.length !== new Set(wanted).size) return m.secretsVaultsUnchanged();
  const vaults = picked.map(({ name }) => hideKeys(name)).join(", ");
  const done = picked.length ? m.secretsVaultsSaved() : m.secretsVaultsSavedNone();
  const saved = await changes.setCrewVaults(
    owner,
    { connection, vaults: picked.map(({ id }) => id) },
    picked.length ? m.secretsVaultsConfirm({ vaults }) : m.secretsVaultsConfirmNone(),
    { saved: done, unchanged: m.secretsVaultsUnchanged() },
  );
  if (typeof saved === "object") return saved.asked;
  return saved ? done : m.secretsVaultsUnchanged();
}
