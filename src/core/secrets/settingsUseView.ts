import type { SecretIdentities } from "./approvalCard";
import type { ProtectedSecrets } from "./protected";
import type { SecretRequests } from "./requests";

type Owner = { protected: ProtectedSecrets; requests: SecretRequests };

/** Secrets as a sentence tells them apart: name, place (empty when none) and reference. */
export function identitiesOf(
  entries: readonly {
    ref: string;
    label: string;
    environment?: string;
    linked?: SecretIdentities[number]["from"];
  }[],
): SecretIdentities {
  return entries.map(({ ref, label, environment, linked }) => ({
    ref,
    label,
    environment: environment ?? "",
    ...(linked ? { from: linked } : {}),
  }));
}

/** Every saved secret, to name a use's secrets among as Settings does; an unreadable list names none. */
export async function savedIdentities(owner: Owner): Promise<SecretIdentities> {
  return identitiesOf(await owner.protected.metadata().catch(() => []));
}

/**
 * The use's own secrets as it prepared them, never a later replacement's name
 * or place, among every other saved secret.
 */
export function withUse(
  saved: SecretIdentities,
  secrets: readonly { ref: string; label: string; environment?: string }[],
): SecretIdentities {
  // A use prepares no 1Password place; its saved entry has it.
  const from = new Map(saved.map((one) => [one.ref, one.from]));
  return [
    ...identitiesOf(secrets).map((one) => {
      const place = from.get(one.ref);
      return place ? { ...one, from: place } : one;
    }),
    ...saved.filter((one) => !secrets.some((secret) => secret.ref === one.ref)),
  ];
}
