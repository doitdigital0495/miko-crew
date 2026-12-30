import { hideKeys } from "../keyFormats";
import type { CrewVaults } from "./authority";
import { canonical, sha256 } from "./custody";
import {
  type LinkedSecretTarget,
  LinkedSecretUnavailable,
  type LinkedUnavailableReason,
  type VaultBrowser,
} from "./linkedSource";
import type { LinkEntry } from "./links";

/**
 * Names are read again after this long. 1Password limits reads per day, so
 * nothing is polled: a search reads, and a search that matches nothing reads
 * once more.
 */
const NAMES_FRESH_MS = 5 * 60_000;
const ITEMS_SHOWN = 50;

export type FoundItem = { item: string; name: string; vault: string; kind: string };
export type FoundField = { ref: string; field: string; id: string; section?: string };
export type VaultFind =
  | { items: FoundItem[]; more?: number }
  | { item: FoundItem; fields: FoundField[] }
  /** Nothing is shared with the crew: no vault is ticked, or 1Password is not connected. */
  | { problem: "off" }
  | { problem: "no-item" }
  | { problem: LinkedUnavailableReason };

type Named = { id: string; title: string; category?: string };
type Shared = {
  browser: VaultBrowser;
  connection: string;
  vaults: readonly { id: string; name: string }[];
};

/**
 * The crew's search of the vaults the person ticked (docs/secrets.md, "The
 * crew's vault search"). Names and the references it handed out live in memory
 * only; no value ever passes here.
 */
export class VaultSearch {
  private connection: string | undefined;
  private readonly names = new Map<string, { at: number; items: Named[] }>();
  private readonly reading = new Map<string, Promise<void>>();
  private readonly handed = new Map<string, LinkedSecretTarget>();

  constructor(
    private readonly options: {
      browser: () => VaultBrowser | undefined;
      chosen: () => CrewVaults | undefined;
      /** The reference of the link already made for this exact field, hand-made or not. */
      linked: (target: LinkedSecretTarget) => Promise<string | undefined>;
      now: () => number;
    },
  ) {}

  /** Read on every use, so an untick, a pause or a disconnect hides names at once. */
  private shared(): Shared | undefined {
    const browser = this.options.browser();
    const connection = browser?.connection();
    const chosen = this.options.chosen();
    if (!browser || !connection || chosen?.connection !== connection) return undefined;
    const vaults = browser.vaults().filter((vault) => chosen.vaults.includes(vault.id));
    return vaults.length > 0 ? { browser, connection, vaults } : undefined;
  }

  shows(target: { connection: string; vaultId: string }): boolean {
    const shared = this.shared();
    return (
      shared?.connection === target.connection &&
      shared.vaults.some((vault) => vault.id === target.vaultId)
    );
  }

  /** The field a handed-out reference names, while its vault is still shared. */
  found(ref: string): LinkedSecretTarget | undefined {
    const target = this.handed.get(ref);
    return target && this.shows(target) ? target : undefined;
  }

  async find(input: { words: string } | { item: string }): Promise<VaultFind> {
    const shared = this.shared();
    if (!shared) return { problem: "off" };
    if (shared.connection !== this.connection) {
      this.names.clear();
      this.handed.clear();
      this.connection = shared.connection;
    }
    try {
      return "item" in input
        ? await this.fields(shared, input.item)
        : await this.items(shared, input.words);
    } catch (error) {
      if (error instanceof LinkedSecretUnavailable) return { problem: error.reason };
      throw error;
    }
  }

  private async items(shared: Shared, words: string): Promise<VaultFind> {
    const wanted = words.toLowerCase().split(/\s+/).filter(Boolean);
    const matching = () =>
      this.listed(shared).filter(({ name, vault, kind }) => {
        const text = `${name} ${vault} ${kind}`.toLowerCase();
        return wanted.every((word) => text.includes(word));
      });
    const before = this.options.now();
    await this.read(shared, NAMES_FRESH_MS);
    let found = matching();
    // An item added since the last read is found without waiting it out.
    if (found.length === 0 && this.oldest(shared) < before) {
      await this.read(shared, 0);
      found = matching();
    }
    const items = found.slice(0, ITEMS_SHOWN);
    return found.length > items.length ? { items, more: found.length - items.length } : { items };
  }

  private async fields(shared: Shared, itemId: string): Promise<VaultFind> {
    const holds = () =>
      shared.vaults.find((vault) =>
        this.names.get(vault.id)?.items.some((item) => item.id === itemId),
      );
    await this.read(shared, NAMES_FRESH_MS);
    if (!holds()) await this.read(shared, 0);
    const vault = holds();
    const item = this.listed(shared).find((one) => one.item === itemId);
    const title = vault && this.names.get(vault.id)?.items.find((one) => one.id === itemId)?.title;
    if (!vault || !item || !title) return { problem: "no-item" };
    const fields: FoundField[] = [];
    for (const field of await shared.browser.fields(vault.id, itemId)) {
      // What the card and Settings will name, so a key pasted as a name never reaches them.
      const target: LinkedSecretTarget = {
        source: "onepassword",
        connection: shared.connection,
        vaultId: vault.id,
        vaultName: hideKeys(vault.name),
        itemId,
        itemName: hideKeys(title),
        fieldId: field.id,
        fieldName: hideKeys(field.label),
        ...(field.sectionId ? { sectionId: field.sectionId } : {}),
        ...(field.sectionName ? { sectionName: hideKeys(field.sectionName) } : {}),
      };
      const ref = (await this.options.linked(target)) ?? foundRef(target);
      this.handed.set(ref, target);
      fields.push({
        ref,
        field: target.fieldName,
        id: field.id,
        ...(target.sectionName ? { section: target.sectionName } : {}),
      });
    }
    // The untick or pause may have come while 1Password was answering.
    return this.shows({ connection: shared.connection, vaultId: vault.id })
      ? { item, fields }
      : { problem: "off" };
  }

  private listed(shared: Shared): FoundItem[] {
    return shared.vaults.flatMap((vault) =>
      (this.names.get(vault.id)?.items ?? []).map((item) => ({
        item: item.id,
        name: hideKeys(item.title),
        vault: hideKeys(vault.name),
        kind: item.category ?? "",
      })),
    );
  }

  private oldest(shared: Shared): number {
    return Math.min(...shared.vaults.map((vault) => this.names.get(vault.id)?.at ?? 0));
  }

  private async read(shared: Shared, fresh: number): Promise<void> {
    await Promise.all(
      shared.vaults.map((vault) => {
        const kept = this.names.get(vault.id);
        if (kept && this.options.now() - kept.at < fresh) return undefined;
        const running = this.reading.get(vault.id);
        if (running) return running;
        const next = shared.browser
          .items(vault.id)
          .then((items) => {
            this.names.set(vault.id, { at: this.options.now(), items });
          })
          .finally(() => this.reading.delete(vault.id));
        this.reading.set(vault.id, next);
        return next;
      }),
    );
  }
}

/**
 * The entry a found field reads as before its link is written. Its revision is
 * of the field alone, so a check and its card name the same credential.
 */
export function foundEntry(ref: string, target: LinkedSecretTarget): LinkEntry {
  const { source, connection, vaultName, itemName, fieldName } = target;
  return {
    ref,
    label: itemName,
    version: 1,
    revision: sha256(canonical(target)),
    discoverable: true,
    updatedAt: 0,
    linked: { source, connection, vaultName, itemName, fieldName },
    found: true,
  };
}

/**
 * One field has one reference, the same after a restart, so a saved decision or
 * a repeated request still names it.
 */
function foundRef(target: LinkedSecretTarget): string {
  const { connection, vaultId, itemId, sectionId = "", fieldId } = target;
  return `op-${sha256(canonical([connection, vaultId, itemId, sectionId, fieldId])).slice(0, 24)}`;
}
