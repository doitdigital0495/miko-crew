import type { ApproverSigner } from "../../core/secrets/approverKey";
import type {
  CustodyRead,
  CustodyRemove,
  CustodySlot,
  CustodyWrite,
  SecretCustody,
} from "../../core/secrets/custody";
import type { LinuxSecretCustody } from "./linuxSecretCustody";

// Nothing is moved: an item is used where it was made, so going back a version
// keeps it. Imports types alone, so the Linux keyring probe's plain Node child
// loads it.

/** What 0.8.19-alpha.9006 and older named each custody item and Windows Hello key. */
// i18n-exempt: names in the person's password store, kept as those versions wrote them
const FORMER_NAMES: Readonly<Record<string, string>> = {
  "Miko Crew Secrets": "Infinitary Secrets",
  "Miko Crew Secrets (development)": "Infinitary Secrets (development)",
  "Miko Crew Secret Approvals": "Infinitary Secret Approvals",
  "Miko Crew Secret Approvals (development)": "Infinitary Secret Approvals (development)",
  "Miko Crew Standby Secrets": "Infinitary Standby Secrets",
  "Miko Crew Standby Secrets (development)": "Infinitary Standby Secrets (development)",
};

export function formerName(name: string): string {
  return FORMER_NAMES[name] ?? name;
}

type Unanswered = Exclude<CustodyRead, { kind: "value" | "absent" }>;

/**
 * One store's custody across its new and former name. The name that holds the
 * root serves every slot, the new one first, so items of two roots never mix.
 * The sign-ins key stands alone: a computer may keep one with no lock beside it.
 * `find` answers which name holds an item, and must never show a dialog.
 *
 * A look the store answered neither way says nothing of where the key is, so
 * its answer is the whole answer: asked again under a guessed name, a store
 * back in time would call the slot absent there and take a new key beside the
 * old one, and what the old one sealed would no longer open.
 */
export function eitherNameCustody(
  name: string,
  make: (name: string) => SecretCustody,
  find: (name: string) => SecretCustody = make,
) {
  const current = make(name);
  const former = make(formerName(name));
  const look = async (custody: SecretCustody, slot: CustodySlot, leave?: AbortSignal) => {
    const read = await custody.read(slot, leave);
    if (read.kind === "value") read.bytes.fill(0);
    return read;
  };
  const newFinder = find(name);
  const formerFinder = find(formerName(name));
  /** The custody that holds the slot, or with `unanswered` the one whose look was answered neither way. */
  const at = async (
    slot: CustodySlot,
    leave?: AbortSignal,
  ): Promise<{ custody: SecretCustody; unanswered?: Unanswered }> => {
    const key = slot === "forge-sign-ins" ? slot : "root";
    for (const [finder, custody] of [
      [newFinder, current],
      [formerFinder, former],
    ] as const) {
      const found = await look(finder, key, leave);
      if (found.kind === "value") return { custody };
      if (found.kind !== "absent") return { custody, unanswered: found };
    }
    return { custody: current };
  };
  return {
    at,
    async read(slot: CustodySlot, leave?: AbortSignal): Promise<CustodyRead> {
      const { custody, unanswered } = await at(slot, leave);
      // A Mac's Unlock reads on past a silent refusal: its dialog is what lets the item be read.
      return unanswered && find === make ? unanswered : custody.read(slot, leave);
    },
    async write(slot: CustodySlot, bytes: Buffer): Promise<CustodyWrite> {
      const { custody, unanswered } = await at(slot);
      return unanswered ? unanswered.kind : custody.write(slot, bytes);
    },
    // Both names, so a reset or a dropped lock leaves no older key to come back.
    async remove(slot: CustodySlot): Promise<CustodyRemove> {
      const first = (await current.remove?.(slot)) ?? "unavailable";
      if (first !== "removed" && first !== "absent") return first;
      const second = (await former.remove?.(slot)) ?? "unavailable";
      return second === "absent" ? first : second;
    },
  };
}

/** The same for a Linux keyring, whose Unlock and password open the name that holds the key. */
export function eitherNameKeyring(
  name: string,
  make: (name: string) => LinuxSecretCustody,
): LinuxSecretCustody {
  const current = make(name);
  const former = make(formerName(name));
  const custody = eitherNameCustody(name, (each) => (each === name ? current : former));
  const rootAt = async () => ((await custody.at("root")).custody === current ? current : former);
  return {
    ...current,
    read: custody.read,
    write: custody.write,
    remove: custody.remove,
    unlock: async () => (await rootAt()).unlock(),
    keyringPassword: {
      offered: () => current.keyringPassword.offered(),
      confirmRoot: async (password) =>
        (await (await rootAt()).keyringPassword.confirmRoot?.(password)) ?? "unavailable",
      open: async (password, create) => (await rootAt()).keyringPassword.open(password, create),
    },
  };
}

/**
 * A Windows PC's signer. The name that holds the device id item also names the
 * Windows Hello key, so the two never come from different names; a new key is
 * made under the new name.
 */
export function eitherNameSigner(
  name: string,
  custodyFor: (name: string) => SecretCustody,
  signerFor: (name: string, custody: SecretCustody) => ApproverSigner,
): ApproverSigner {
  const items = custodyFor(name);
  const formerItems = custodyFor(formerName(name));
  const current = signerFor(name, items);
  const former = signerFor(formerName(name), formerItems);
  const names = eitherNameCustody(name, (each) => (each === name ? items : formerItems));
  const held = async () => {
    const { custody, unanswered } = await names.at("root");
    if (unanswered) return undefined;
    return custody === items ? current : former;
  };
  return {
    ...current,
    read: async () => (await held())?.read(),
    sign: async (message, reason) => (await held())?.sign(message, reason),
  };
}
