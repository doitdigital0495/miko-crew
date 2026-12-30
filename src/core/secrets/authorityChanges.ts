import { randomUUID } from "node:crypto";
import * as m from "@shared/i18n/messages.generated";
import { secretName as nameOf } from "@shared/secretNames";
import { SAVED_DECISION_WORDS, SECRETS_WORDS, type SecretsView } from "@shared/secrets";
import { askingView } from "../askedFromAView";
import type { RemoteDecision } from "./approvals";
import type {
  AlwaysAllowedRule,
  ApprovalDevice,
  Authority,
  AuthorityChange,
  CrewVaults,
  Rule,
} from "./authority";
import type { SecretChangeElsewhere } from "./fromAWindow";
import { allowedKept, allowingKeys, type DecisionEntries, withoutKept } from "./keptDecisions";
import type { ProtectedSecrets } from "./protected";
import { alwaysOff, type RemovalQuestion, removeRule, withoutRemoval } from "./removalQuestion";
import { SECRET_REQUEST_LIFETIME_MS, type SecretRequests } from "./requests";
import { identitiesOf } from "./settingsUseView";

/** What a change to the saved authority reads of Secrets' protected owner (`SecretsSettings`' own). */
type Owner = { protected: ProtectedSecrets; requests: SecretRequests };
type Question = NonNullable<SecretsView["question"]>;

/** What `SecretsSettings` lends the changes to its saved decisions and approving devices. */
export type AuthorityChangesHost = {
  /** The controller's options (`SecretsSettingsOptions`, where each is described). */
  options: {
    approvingMac?: (paired: string) => boolean;
    alwaysOff?: () => boolean;
    changedElsewhere?: (change: SecretChangeElsewhere) => void;
  };
  now: () => number;
  /**
   * Asks one question on its row in Settings (docs/secrets.md, "Asking in
   * place"), in the window that asked or the one `window` names.
   */
  askInPlace: (
    group: string,
    about: Question["about"],
    title: string,
    lines: readonly string[],
    answers: {
      confirm: { label: string; run: (proof?: RemoteDecision) => Promise<void> };
      keep: string;
      removal?: Question["removal"];
      handedOff?: true;
      grant?: true;
      onKeep?: (proof?: RemoteDecision) => Promise<void>;
    },
    window?: string,
  ) => void;
  /** The question waiting in that window, once one whose time ran out is dropped. */
  liveQuestion: (window: string) => Question | undefined;
  /** Says a line in the status line of the window that asked. */
  say: (line: string) => void;
  /** Each window's status line, by `askingWindow`; `""` is this computer's own window. */
  said: Map<string, string>;
};

/**
 * Changes to the saved decisions and approving devices (docs/secrets.md,
 * "Saved decisions", "Signed removals"), for Settings' controller
 * (`SecretsSettings`): a removal asked on its row and saved under this
 * computer's fresh confirmation, or signed by an approving computer, and the devices an enrollment saves.
 */
export class SecretAuthorityChanges {
  constructor(private readonly host: AuthorityChangesHost) {}

  /** Rules stay as saved; only the approval devices change, under fresh local confirmation. */
  async saveDevices(
    owner: Owner,
    change: (devices: ApprovalDevice[]) => ApprovalDevice[],
    reason: string,
  ): Promise<boolean> {
    const authority = owner.protected.authority();
    if (!authority) return false;
    return this.saveAuthority(
      owner,
      authority.rules,
      change(structuredClone(authority.devices)),
      reason,
    );
  }

  /**
   * Sets one of the captain's own secrets to Always allowed (docs/secrets.md,
   * "Always allowed") under this computer's fresh confirmation: its Ask rules
   * go, since the setting outranks them, and its Never rules stay and still
   * refuse. The caller has checked the window, the policy and the secret.
   */
  async alwaysOn(
    owner: Owner,
    ref: string,
    name: string,
    entries: DecisionEntries,
  ): Promise<boolean> {
    const authority = owner.protected.authority();
    if (!authority) return false;
    return this.confirmChange(
      owner,
      allowingKeys(authority, [ref], entries),
      m.settingsSecretsAlwaysConfirm({ name }),
    );
  }

  /**
   * Asks on the secret's row in this computer's own window, stating what
   * Always allowed gives away. The system's prompt after it cannot: Linux
   * shows the installed policy's fixed words, not the reason it is given.
   */
  askAlwaysOn(ref: string, name: string, run: () => Promise<void>): void {
    this.host.askInPlace(
      `always-${ref}`,
      { kind: "always", ref },
      m.settingsSecretsAlwaysConfirm({ name }),
      [m.settingsSecretsAlwaysNote(), SAVED_DECISION_WORDS.confirm],
      { confirm: { label: SECRETS_WORDS.always, run }, keep: SECRETS_WORDS.deny },
    );
  }

  offerAlwaysOn(owner: Owner, ref: string, name: string, paired: string, entries: DecisionEntries) {
    const signed = owner.protected.proposeAuthorityAddition(
      ref,
      paired,
      this.host.now() + SECRET_REQUEST_LIFETIME_MS,
      () => !this.host.options.alwaysOff?.() && this.host.options.approvingMac?.(paired) === true,
      entries,
    );
    if (!signed) return;
    const saved = m.settingsSecretsAlwaysOnSaved({ name });
    this.host.askInPlace(
      `always-${ref}`,
      { kind: "always", ref },
      m.settingsSecretsAlwaysConfirm({ name }),
      [m.settingsSecretsAlwaysNote()],
      {
        confirm: {
          label: SECRETS_WORDS.always,
          run: async (proof) => {
            const stored = await signed.save(proof);
            if (stored) this.confirmed(paired, saved);
            this.host.say(stored ? saved : SAVED_DECISION_WORDS.unchanged);
          },
        },
        keep: SECRETS_WORDS.deny,
        removal: signed.challenge,
      },
    );
  }

  private confirmed(window: string, decision: string, secret?: string) {
    this.host.options.changedElsewhere?.({
      kind: "decision",
      window,
      decision,
      ...(secret ? { secret } : {}),
    });
  }

  /**
   * Asks on the secret's row before it asks you again, then saves under this
   * computer's fresh confirmation, or an approving computer's signed removal.
   */
  async offerAlwaysOff(owner: Owner, ref: string, name: string): Promise<void> {
    const authority = owner.protected.authority();
    if (!authority?.alwaysAllowed?.includes(ref)) return;
    await this.offerRemoval(owner, authority, alwaysOff(ref, name), () =>
      this.saveAuthority(
        owner,
        authority.rules,
        authority.devices,
        m.settingsSecretsAlwaysOffConfirm({ name }),
        authority.revision,
        { alwaysAllowed: (authority.alwaysAllowed ?? []).filter((one) => one !== ref) },
      ),
    );
  }

  /**
   * The next saved decisions and approval devices, under fresh local
   * confirmation. A card shown against an older revision saves nothing.
   * `alwaysAllowed` absent keeps the secrets set to Always allowed; a hidden
   * entry's or a forgotten secret's is left out either way.
   */
  private async saveAuthority(
    owner: Owner,
    rules: Rule[],
    devices: ApprovalDevice[],
    reason: string,
    revision?: number,
    changes: {
      grants?: AlwaysAllowedRule[];
      bound?: { ref: string; version: number; revision?: string };
      alwaysAllowed?: string[];
    } = {},
  ): Promise<boolean> {
    // The revision is checked after the read, so a change saved meanwhile is never overwritten by stale rules.
    const entries = await owner.protected.metadata();
    const current = owner.protected.authority();
    if (!current || (revision !== undefined && current.revision !== revision)) return false;
    return this.confirmChange(
      owner,
      {
        rules: withoutKept(rules, entries),
        devices,
        ...(changes.grants ? { grants: changes.grants } : {}),
        alwaysAllowed: allowedKept(changes.alwaysAllowed ?? current.alwaysAllowed ?? [], entries),
      },
      reason,
      changes.bound,
    );
  }

  private async confirmChange(
    owner: Owner,
    change: AuthorityChange,
    reason: string,
    bound?: { ref: string; version: number; revision?: string },
  ) {
    const proposal = owner.protected.proposeAuthority(change);
    if (!proposal) return false;
    const proof = await owner.protected.confirmAuthority(
      proposal.digest,
      this.host.now() + SECRET_REQUEST_LIFETIME_MS,
      reason,
    );
    return (
      !!proof &&
      (await owner.protected.saveAuthority(proposal.authority, proof, bound)) === "stored"
    );
  }

  /**
   * One secret's Always allowed, set or removed under this computer's fresh
   * confirmation of that exact revision (docs/secrets.md, "Always allowed");
   * an Asks you switch is `grant` undefined. Every other rule and device stays.
   */
  async setGrant(
    owner: Owner,
    secret: string,
    grant: Pick<AlwaysAllowedRule, "projects" | "computers"> | undefined,
    reason: string,
    /** The credential the person saw; a grant is saved only while it is still that exact one. */
    bound?: { ref: string; version: number; revision?: string },
    /** The lines said once an approving computer's signature settles the change. */
    after?: { saved: string; unchanged: string },
  ): Promise<boolean | { asked: string }> {
    const authority = owner.protected.authority();
    if (!authority) return false;
    const others = (authority.grants ?? []).filter((one) => one.secret !== secret);
    const kept = (authority.grants ?? []).find((one) => one.secret === secret);
    const next = grant
      ? [...others, { id: kept?.id ?? randomUUID(), secret, ...structuredClone(grant) }]
      : others;
    const credential = grant ? bound : undefined;
    // Where this computer cannot confirm the person, or the change came from a
    // window on another computer, an enrolled approving computer signs it.
    if (askingView() !== undefined || !(await owner.protected.canConfirm()))
      return this.signGrant(owner, authority, secret, next, credential, reason, after);
    return this.saveAuthority(
      owner,
      authority.rules,
      authority.devices,
      reason,
      authority.revision,
      { grants: next, bound: credential },
    );
  }

  /**
   * Saves which 1Password vaults the crew may search, under the same fresh
   * confirmation as Always allowed, or an approving computer's signature where
   * that cannot be given here. It runs outside the owner's change queue, so a
   * prompt nobody answers holds up no other change.
   */
  async setCrewVaults(
    owner: Owner,
    crewVaults: CrewVaults,
    reason: string,
    after: { saved: string; unchanged: string },
  ): Promise<boolean | { asked: string }> {
    const authority = owner.protected.authority();
    if (!authority) return false;
    const next = { rules: authority.rules, devices: authority.devices, crewVaults };
    if (askingView() === undefined && (await owner.protected.canConfirm()))
      return this.confirmChange(owner, next, reason);
    return this.sign(owner, authority, next, {
      group: "crew-vaults",
      // Every approving computer's build draws and signs a rule question, so
      // the vault choice is asked as one, under a name no saved rule has.
      about: { kind: "rule", rule: "crew-vaults" },
      title: reason,
      only: { vaults: true },
      after,
    });
  }

  /**
   * Asks the approving computer to sign one secret's Always allowed change: the
   * window that asked when it is an enrolled approving device, else a paired
   * Mac that approves (`removalMac`). The exact digest is what it signs, so
   * the saved rules and devices cannot change under it.
   */
  private signGrant(
    owner: Owner,
    authority: Authority,
    secret: string,
    grants: AlwaysAllowedRule[],
    bound: { ref: string; version: number; revision?: string } | undefined,
    title: string,
    after: { saved: string; unchanged: string } | undefined,
  ): false | { asked: string } {
    return this.sign(
      owner,
      authority,
      { rules: authority.rules, devices: authority.devices, grants },
      {
        group: `grant-${secret}`,
        // The question sits on the secret's row, where the switch is.
        about: { kind: "forget", ref: secret },
        title,
        only: { grants: true, bound },
        after,
        grant: true,
      },
    );
  }

  private sign(
    owner: Owner,
    authority: Authority,
    next: AuthorityChange,
    ask: {
      group: string;
      about: Question["about"];
      title: string;
      only: NonNullable<Parameters<ProtectedSecrets["proposeAuthorityRemoval"]>[3]>;
      after: { saved: string; unchanged: string } | undefined;
      grant?: true;
    },
  ): false | { asked: string } {
    const remote = askingView();
    const target = remote ? undefined : this.removalMac(authority.devices);
    const paired = remote ?? target?.paired;
    if (!paired) return false;
    if (target && this.host.liveQuestion(target.paired)) {
      return { asked: m.secretsGrantMacBusy({ mac: target.label }) };
    }
    const signed = owner.protected.proposeAuthorityRemoval(
      next,
      paired,
      this.host.now() + SECRET_REQUEST_LIFETIME_MS,
      ask.only,
    );
    if (!signed) return false;
    if (!ask.after) return false;
    const { saved, unchanged } = ask.after;
    const status = (message: string) => {
      if (target) this.host.said.set("", message);
      this.host.say(message);
    };
    this.host.askInPlace(
      ask.group,
      ask.about,
      ask.title,
      [m.secretsGrantSignedBody()],
      {
        confirm: {
          label: m.secretsGrantSignedConfirm(),
          run: async (proof) => status((await signed.save(proof)) ? saved : unchanged),
        },
        keep: m.secretsGrantSignedKeep(),
        ...(target ? { onKeep: async () => status(unchanged), handedOff: true as const } : {}),
        removal: signed.challenge,
        ...(ask.grant ? { grant: ask.grant } : {}),
      },
      ...(target ? [target.paired] : []),
    );
    return {
      asked: target ? m.secretsGrantOnMac({ mac: target.label }) : m.secretsGrantAskedHere(),
    };
  }

  async offerDecisions(
    owner: Owner,
    current: readonly Rule[],
    next: Rule[],
    entries: readonly { ref: string; label: string; environment?: string }[],
  ): Promise<void> {
    const words = SAVED_DECISION_WORDS;
    const named = identitiesOf(entries);
    const same = (a: Rule, b: Rule) =>
      a.id === b.id &&
      a.effect === b.effect &&
      a.secret === b.secret &&
      a.operation === b.operation &&
      a.note === b.note;
    const removed = current.filter((rule) => !next.some((one) => same(one, rule)));
    const kept = next.every((rule) => current.some((one) => same(one, rule)));
    const authority = owner.protected.authority();
    const [rule] = removed;
    if (!kept || removed.length !== 1 || !rule || !authority) {
      this.host.say(words.onlyRemove);
      return;
    }
    await this.offerRemoval(owner, authority, removeRule(rule, nameOf(named, rule.secret)), () =>
      this.saveAuthority(
        owner,
        next,
        authority.devices,
        "Confirm the exact change to your saved Secrets decisions shown in Miko Crew.",
        authority.revision,
      ),
    );
  }

  async offerRemoval(
    owner: Owner,
    authority: Authority,
    spec: RemovalQuestion,
    local: () => Promise<boolean>,
  ) {
    const { group, about, title, lines, confirm, keep, saved, unchanged } = spec;
    const remote = askingView();
    const target = remote
      ? undefined
      : (await owner.protected.canConfirm())
        ? undefined
        : this.removalMac(authority.devices);
    const next = withoutRemoval(authority, about);
    const signed = remote ? this.signedRemoval(owner, next, remote) : undefined;
    if (remote && !signed) return;
    this.host.askInPlace(
      group,
      about,
      title,
      target
        ? [...lines.slice(0, -1), m.settingsSecretsRemovalOnMac({ mac: target.label })]
        : lines,
      {
        confirm: {
          label: confirm,
          run: async (proof) => {
            if (target) return this.handOffRemoval(owner, target, authority, spec);
            const stored = signed ? await signed.save(proof) : await local();
            if (stored && remote) this.confirmed(remote, saved, spec.secret);
            this.host.say(stored ? saved : unchanged);
          },
        },
        keep,
        removal: signed?.challenge,
      },
    );
  }

  removalMac(devices: ApprovalDevice[] = []) {
    return devices.find(
      (device): device is ApprovalDevice & { paired: string } =>
        !!device.paired && this.host.options.approvingMac?.(device.paired) === true,
    );
  }

  private handOffRemoval(
    owner: Owner,
    target: ApprovalDevice & { paired: string },
    authority: Authority,
    spec: RemovalQuestion,
  ): void {
    const { about, title, lines, confirm, keep, saved, unchanged } = spec;
    const reachable = this.host.options.approvingMac?.(target.paired);
    if (reachable && this.host.liveQuestion(target.paired)) {
      this.host.say(m.settingsSecretsRemovalMacBusy({ mac: target.label }));
      return;
    }
    const next = withoutRemoval(authority, about);
    const signed =
      reachable &&
      owner.protected.authority()?.revision === authority.revision &&
      this.signedRemoval(owner, next, target.paired);
    if (!signed) {
      this.host.say(unchanged);
      return;
    }
    const status = (message: string) => {
      this.host.said.set("", message);
      this.host.say(message);
    };
    this.host.say(m.settingsSecretsRemovalOnMac({ mac: target.label }));
    this.host.askInPlace(
      "handed-off-removal",
      about,
      title,
      lines,
      {
        confirm: {
          label: confirm,
          run: async (proof) => {
            const stored = await signed.save(proof);
            if (stored) this.confirmed(target.paired, saved, spec.secret);
            status(stored ? saved : unchanged);
          },
        },
        keep,
        onKeep: async () => status(unchanged),
        removal: signed.challenge,
        handedOff: true,
      },
      target.paired,
    );
  }

  private signedRemoval(owner: Owner, next: AuthorityChange, paired: string) {
    return owner.protected.proposeAuthorityRemoval(
      next,
      paired,
      this.host.now() + SECRET_REQUEST_LIFETIME_MS,
    );
  }
}
