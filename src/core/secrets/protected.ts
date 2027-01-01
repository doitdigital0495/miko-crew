import { mkdir, rm, stat } from "node:fs/promises";
import { canReplaceSeal } from "@shared/secretSeal";
import type { PairedCopyAnswer, PairedCopyInput } from "@shared/secrets";
import {
  type ConfirmReason,
  LocalApprovals,
  type LocalProof,
  RemoteApprovals,
  type RemoteDecision,
  type RowsDecision,
} from "./approvals";
import {
  type Authority,
  type AuthorityChange,
  type Evaluation,
  namedSecrets,
  ProtectedAuthority,
  type RunPlace,
  type StandbyLockEntry,
} from "./authority";
import type { SourceOutput } from "./bringOutput";
import { BrokeredUses, type BrokerUseDescription } from "./brokeredUses";
import type { SecretBroker } from "./brokers";
import type { MoveSeal, StandbyFiles } from "./carriedApprovers";
import type { SealedForCopies } from "./carriedLinks";
import { ConfirmedLocks } from "./confirmedLocks";
import { CrewUses } from "./crewUses";
import { type CustodyRefusal, canonical, RootKeys, type SecretCustody, sha256 } from "./custody";
import { countedCustody } from "./custodyWait";
import { HeldYeses, type OpenedYeses } from "./heldYeses";
import { type HistoryItem, type JournalEntry, UseJournal } from "./journal";
import type { DecisionEntries } from "./keptDecisions";
import type { LinkedSecretSource, LinkedSecretTarget } from "./linkedSource";
import { type LinkEntry, SecretLinks } from "./links";
import type { ProjectUse, YesProject } from "./projectUses";
import type {
  ProtectedSecretsOptions as BaseOptions,
  RecoveryRestore,
  SecretsStartOver,
} from "./protectedTypes";
import { ReadAccess, type ReadPermission } from "./readAccess";
import {
  leavesComputers,
  type PreparedRecipient,
  type RecipientFacts,
  type RecipientRefusal,
} from "./recipient";
import type { RecoveryFiles } from "./recoveryArchive";
import {
  hasSecretHomeRecords,
  openSecretHome,
  type SecretHome,
  secretHistoryFiles,
} from "./recoveryHome";
import { type Replacement, replaceSecretHome } from "./recoveryReplacement";
import { type RecoveryBackup, type RecoverySave, RecoverySealing } from "./recoverySealing";
import type { RecoveryWindow } from "./recoveryWindow";
import {
  type ElsewhereCheck,
  type ElsewhereUse,
  type EndedUseReceipt,
  type Injection,
  type Prepared,
  type SecretReference,
  type SecretsBackend,
  type UseAsker,
  type UseCheck,
  type UseCheckInput,
  type UseComputer,
  type UseReceipt,
  validInjection,
} from "./requests";
import { homeSecretRunsLeft, runsDirOf } from "./runFolder";
import { SavedProjectUses } from "./savedProjectUses";
import { SavedTaskUses } from "./savedTaskUses";
import { SecretCopies } from "./secretCopies";
import { putWithCopies, sourceCurrent } from "./secretGiveCopies";
import { SecretWrites } from "./secretWrites";
import { checkSignedUses } from "./signedUses";
import type { TaskUse, TaskUseSecret } from "./taskUses";
import { UseChecks } from "./useChecks";
import { UseConfirmations } from "./useConfirmations";
import type { UseDescription } from "./useDescription";
import {
  type PreparedSecret,
  type SecretMetadataInput,
  SecretVault,
  type VaultEntry,
} from "./vault";
import { foundEntry, VaultSearch } from "./vaultSearch";
import type { WiderTaskUse } from "./widerTaskUses";

export type { BrokerUseDescription, PreparedSecret, RecoveryBackup, RecoverySave };

/** How long a use goes on asking a store that gives no answer, before it ends unused. */
const CUSTODY_PATIENCE_MS = 5 * 60_000;
/** Between two of those questions, so other work gets its turn on the store. */
const CUSTODY_RETRY_MS = 1_000;

/** Whether this owner can serve uses, or why not. Every state but `available` refuses every use. */
export type SecretsAvailability = "available" | CustodyRefusal | "tampered";

export type { RecoveryRestore, SecretsStartOver };

export type ProtectedSecretsOptions = BaseOptions & {
  /**
   * Miko Crew's own command folders (`axi-bin`, `load-bin`), which a crew
   * use may never run (`task-command`, docs/secrets.md, "The crew's pre-check").
   */
  commandFolders?: () => readonly string[];
  /**
   * Whether a yes past one task applies: a secret set to Always allowed
   * (docs/secrets.md, "Always allowed") and a project's yes ("For this
   * project"). False while the administrator's policy turns them off
   * (`disableSecretsWithoutAsking`), and then every saved one applies to
   * nothing. Absent, they apply.
   */
  standing?: () => boolean;
  /**
   * Tests only. Upstream's wider approvals: Always allowed per secret, a task
   * allowance for any program that survives a restart, a project's yes, lasting decisions signed
   * by a paired computer, and a card's Allow counting as a check's consent. No
   * shipped caller, setting, environment value or message sets it. Absent, every
   * approval keeps Miko Crew's scope (docs/secrets.md, "Saved decisions").
   */
  widerApprovals?: boolean;
  /** The connection copies a replaced secret was written into (`putWithCopies`); it returns at once, inside the write. */
  copiesReplaced?: (refs: readonly string[]) => void;
};

type Ready = {
  home: SecretHome;
  keys: RootKeys;
  vault: SecretVault;
  links: SecretLinks;
  authority: ProtectedAuthority;
  journal: UseJournal;
  local: LocalApprovals;
  remote: RemoteApprovals;
  yeses: OpenedYeses;
};

/** What a move asks of the owner on the old home (docs/devices.md, "Secrets in a move"). */
export type MoveOwner = Pick<
  ProtectedSecrets,
  "canConfirm" | "approvers" | "confirmMove" | "sealForMove" | "endMove"
>;

/**
 * The protected Secrets backend (docs/secrets.md): native root custody, a
 * sealed vault, protected rules, an exact recipient, a durable journal and
 * trusted approvals behind `SecretRequests`. It refuses whenever any of them is
 * unavailable - there is no plaintext, environment or unprotected fallback. The
 * app builds it on macOS and Linux from the host's native custody
 * (src/main/host/nativeSecrets.ts); without that capability every use refuses.
 */
export class ProtectedSecrets implements SecretsBackend {
  private readonly described = new Map<string, UseDescription>();
  /** The exact records a use that may be allowed for its task prepared: a task yes is granted at these, never at what is saved by then. */
  private readonly forTaskRecords = new Map<string, TaskUseSecret[]>();
  /** Uses the captain allowed for their project, whose yes is granted once the run began. */
  private readonly forProjectGrants = new Map<string, YesProject>();
  /**
   * Uses the captain allowed for their task or project, whose run starts where
   * it is (docs/secrets.md, "Allow for this task"): here the owner binds it again
   * in place, and a computer that runs work hears so with its values.
   */
  private readonly firstInPlace = new Set<string>();
  private readonly now: () => number;
  private readonly brokered: BrokeredUses;
  private readonly crewUses: CrewUses;
  private readonly linkedSources = new Map<string, LinkedSecretSource>();
  private readonly readAccess: ReadAccess;
  private readonly copies: SecretCopies;
  private readonly yeses: HeldYeses;
  private readEpoch = 0;
  private materialEpoch = 0;
  private readonly secretWrites = new SecretWrites();
  /** How many recoveries or start-overs began, one that failed included. */
  private recoveries = 0;
  private mutation: Promise<unknown> = Promise.resolve();
  private recovering = false;
  private retired = false;
  /** A native authority write threw, so only the next start can read whether it took. */
  private unsettled = false;
  private readonly sealing: RecoverySealing;
  private readonly confirmedLocks: ConfirmedLocks;
  private readonly checks: UseChecks;
  private readonly confirmations: UseConfirmations;
  readonly vaultSearch: VaultSearch;
  /** The uses prepared or preparing that name each link the app made, by reference. */
  private readonly foundHolders = new Map<string, Set<string>>();

  private constructor(
    private readonly options: ProtectedSecretsOptions,
    readonly availability: SecretsAvailability,
    private readonly ready?: Ready,
  ) {
    this.now = options.now ?? Date.now;
    this.readAccess = new ReadAccess(this.now);
    this.copies = new SecretCopies(ready, {
      now: this.now,
      authentication: options.authentication,
      current: () => this.custodyCurrent(),
      change: (work) => this.change(work),
    });
    this.yeses = new HeldYeses(ready?.yeses, {
      now: this.now,
      wider: this.widerApprovals,
      standing: () => this.standing(),
      alwaysAllowed: () => ready?.authority.authority.alwaysAllowed ?? [],
      projectOf: (task) => this.projectOf(task),
      sameProject: (task, other) => options.sameProject?.(task, other) ?? false,
    });
    this.brokered = new BrokeredUses(ready, {
      now: this.now,
      stopped: () => this.recovering || this.retired,
      writes: (refs) => this.secretWrites.of(refs),
      recoveries: () => this.recoveries,
      readEpoch: () => this.readEpoch,
      readAccess: this.readAccess,
      current: () => this.custodyCurrent({ waits: true }),
      authorizationCurrent: (authorityRevision) => this.authorizationCurrent(authorityRevision),
      standing: () => this.standing(),
      wider: () => this.widerApprovals,
    });
    this.sealing = new RecoverySealing(ready, {
      now: this.now,
      authentication: options.authentication,
      stopped: () => this.recovering || this.retired,
      current: () => this.custodyCurrent(),
      change: (write) => this.change(write),
      canConfirm: () => this.canConfirm(),
    });
    this.crewUses = new CrewUses(ready, options, {
      stopped: () => this.recovering || this.retired,
      current: () => this.custodyCurrent({ waits: true }),
      described: this.described,
      forTaskRecords: this.forTaskRecords,
      forProjectGrants: this.forProjectGrants,
      firstInPlace: this.firstInPlace,
      secretWrites: this.secretWrites,
      yeses: this.yeses,
      linkedSources: this.linkedSources,
      anyEntry: (ready, ref) => this.anyEntry(ready, ref),
      evaluate: (from, refs, run, place) => this.evaluate(from, refs, run, place),
      setForEvery: (from, refs) => this.setForEvery(from, refs),
      projectOf: (task) => (this.widerApprovals ? this.projectOf(task) : undefined),
      offersProject: (request) => this.offersProject(request),
      boundInPlace: (shown, bind) => this.boundInPlace(shown, bind),
      canConfirm: () => this.canConfirm(),
      approvers: () => this.approvers(),
    });
    this.confirmedLocks = new ConfirmedLocks(ready, {
      stopped: () => this.recovering || this.retired,
      current: () => this.custodyCurrent(),
      change: (write) => this.change(write),
      uncertain: () => this.uncertainWrite(),
    });
    this.checks = new UseChecks(ready, {
      options,
      stopped: () => this.recovering || this.retired,
      // A pre-check records and runs nothing, so one whose asker stopped waiting is dropped.
      current: (leave) => this.custodyCurrent({ leave }),
      canConfirm: () => this.canConfirm(),
      approvers: () => this.approvers(),
      crewEntries: async (_from, env) => ready && this.crewUses.crewEntries(ready, env),
      evaluate: (from, refs, run, place) =>
        this.evaluate(
          from,
          refs,
          run,
          place && this.crewUses.placeOf(place.asker, place.computer, place.inCopy),
        ),
      coverageFor: (_from, ...run) => ready && this.crewUses.coverageFor(ready, ...run),
    });
    this.confirmations = new UseConfirmations(ready, {
      forTask: (request) => this.described.get(request)?.forTask,
      forProject: (request) => this.offersProject(request)?.id,
      shortReadEligible: (request) => this.brokered.get(request)?.description.shortReadEligible,
      readEpoch: () => this.readEpoch,
    });
    for (const broker of options.brokers ?? []) this.registerBroker(broker);
    for (const source of options.linkedSources ?? []) this.registerLinkedSource(source);
    this.vaultSearch = new VaultSearch({
      browser: () => this.linkedSources.get("onepassword")?.browse,
      chosen: () => this.authority()?.crewVaults,
      linked: (target) => this.linkedRef(target),
      now: this.now,
    });
  }

  registerBroker(broker: SecretBroker): void {
    this.brokered.registerBroker(broker);
  }

  /** Trusted-code-only linked credential source; never registered from IPC, agent or saved data. */
  registerLinkedSource(source: LinkedSecretSource): void {
    if (this.linkedSources.has(source.id)) throw new Error("Duplicate linked secret source.");
    this.linkedSources.set(source.id, source);
  }

  /**
   * Open the owner. Always answers: an owner that cannot open is a refusing one,
   * so a headless start with no custody reports `unavailable` honestly. Private
   * run folders a previous process left are removed first, whatever happens next.
   */
  static async open(options: ProtectedSecretsOptions): Promise<ProtectedSecrets> {
    const now = options.now ?? Date.now;
    await mkdir(options.dir, { recursive: true, mode: 0o700 });
    for (const left of homeSecretRunsLeft(options.dir, runsDirOf(options)))
      await rm(left, { recursive: true, force: true });
    const home = await openSecretHome(options.dir, options.custody);
    if (typeof home === "string") return new ProtectedSecrets(options, home);
    const keys = await RootKeys.open(home.custody, {
      initialize: options.initialize === true,
      hasRecords: await hasSecretHomeRecords(options.dir),
    });
    if (typeof keys === "string") return new ProtectedSecrets(options, keys);
    const authority = await ProtectedAuthority.load(home.dir, keys, home.custody).catch(
      () => "unavailable" as const,
    );
    if (typeof authority === "string") {
      keys.destroy();
      return new ProtectedSecrets(options, authority);
    }
    const saved = new SavedTaskUses(home.dir, keys, home.custody);
    const savedProjects = new SavedProjectUses(home.dir, keys, home.custody);
    const wider = options.widerApprovals === true;
    const opened = new ProtectedSecrets(options, "available", {
      home,
      keys,
      vault: new SecretVault(home.dir, keys, now),
      links: new SecretLinks(home.dir, keys, now),
      authority,
      journal: await UseJournal.open(home.dir, keys, now),
      local: new LocalApprovals(options.authentication, now),
      remote: new RemoteApprovals(now),
      // Yeses a wider build saved are left on disk, unread and unchanged (`HeldYeses`).
      yeses: {
        taskUses: { saved, loaded: wider ? await saved.load() : [] },
        projectUses: { saved: savedProjects, loaded: wider ? await savedProjects.load() : [] },
      },
    });
    await opened.dropUnusedFound();
    return opened;
  }

  async list(): Promise<SecretReference[]> {
    const entries = await this.metadata();
    const hidden = new Set<string>();
    for (const entry of entries)
      if ("found" in entry && this.ready) {
        const opened = await this.ready.links.open(entry.ref);
        if (!opened || !this.vaultSearch.shows(opened.target)) hidden.add(entry.ref);
      }
    return this.retired
      ? []
      : entries
          .filter((entry) => entry.discoverable && !hidden.has(entry.ref))
          .map(({ ref, label, version, environment }) => ({
            ref,
            label,
            version: String(version),
            // Context for telling two of one name apart, never a filter.
            ...(environment ? { environment } : {}),
          }));
  }

  restored(): { intent: string; inputDigest: string; receipt: UseReceipt }[] {
    return this.ready?.journal.restored() ?? [];
  }

  /** The uses this opening ended because Miko Crew stopped while they waited or ran (`UseJournal.cutOff`). */
  cutOff(): { intent: string; receipt: EndedUseReceipt }[] {
    return this.ready?.journal.cutOff() ?? [];
  }

  /** Whether Always allowed and project yeses apply now (`ProtectedSecretsOptions.standing`). */
  standing(): boolean {
    try {
      return this.options.standing?.() !== false;
    } catch {
      return false;
    }
  }

  /** `ProtectedSecretsOptions.widerApprovals`: false in every shipped build. */
  get widerApprovals(): boolean {
    return this.options.widerApprovals === true;
  }

  /** The task's project now, or none where its record could not be read. */
  private projectOf(task: string): YesProject | undefined {
    try {
      return this.options.projectOf?.(task);
    } catch {
      return undefined;
    }
  }

  /**
   * The project a waiting use's For this project covers, while it may be
   * given: only with `widerApprovals`, while the policy lets it apply and the
   * task is still in the project it was asked in, which is the one its card
   * names.
   */
  offersProject(request: string): YesProject | undefined {
    const use = this.described.get(request);
    if (!this.widerApprovals || !use?.forTask || !use.forProject || !this.standing())
      return undefined;
    return this.projectOf(use.forTask)?.id === use.forProject.id
      ? { ...use.forProject }
      : undefined;
  }

  /** Whether every one of these secrets is set to Always allowed, while the policy lets it apply. */
  private setForEvery(ready: Pick<Ready, "authority">, refs: readonly string[]): boolean {
    const allowed = ready.authority.authority.alwaysAllowed ?? [];
    if (!this.widerApprovals) return false;
    return refs.length > 0 && this.standing() && refs.every((ref) => allowed.includes(ref));
  }

  /**
   * The saved decisions a run meets, with Always allowed only while the policy
   * lets it apply. The one reading every use and check takes.
   */
  private evaluate(
    ready: Pick<Ready, "authority">,
    refs: string[],
    run: Pick<PreparedRecipient, "facts" | "operations">,
    place?: RunPlace,
  ): Evaluation {
    const saved = ready.authority.evaluate(
      refs,
      run.operations,
      place,
      this.standing(),
      this.widerApprovals,
    );
    // No allow saved before covers a run whose secrets leave the person's computers; a Never still does.
    return saved.effect === "allow" && leavesComputers(run.facts)
      ? { effect: "ask", matched: [] }
      : saved;
  }

  /** Live owner facts, rechecked synchronously at delivery after all awaited validation. */
  private authorizationCurrent(authorityRevision: number): boolean {
    return (
      !this.recovering &&
      !this.retired &&
      this.ready?.authority.authority.revision === authorityRevision
    );
  }

  async prepare(
    input: Injection,
    request: string,
    _expires: number,
    asker?: UseAsker,
  ): Promise<Prepared> {
    return this.preparingFound(input.env, request, () =>
      this.crewUses.prepareProgram(input, request, undefined, asker),
    );
  }

  /** A use refused while preparing leaves no link behind; one that is prepared drops it when it ends. */
  private async preparingFound(
    env: Record<string, string>,
    request: string,
    prepare: () => Promise<Prepared>,
  ): Promise<Prepared> {
    await this.holdFound(env, request);
    const prepared = await prepare().catch(async (error: unknown) => {
      await this.dropUnusedFound(request);
      throw error;
    });
    if (!prepared || !("dispose" in prepared)) {
      await this.dropUnusedFound(request);
      return prepared;
    }
    const { dispose } = prepared;
    return {
      ...prepared,
      dispose: async (ended) => {
        await dispose(ended);
        // Not awaited: a recovery ends its waiting uses while it holds the change
        // lock. A link this misses is removed at the next start.
        if (ended !== "waiting" && ended !== "executing")
          void this.dropUnusedFound(request).catch(() => undefined);
      },
    };
  }

  /** Bring is a one-time protected use: saved Allow never releases a key to an import. */
  async prepareBringProgram(
    input: Injection,
    request: string,
    capture: { limitMs: number; authorized(): boolean; receive(output: SourceOutput): void },
  ): Promise<Prepared> {
    if (!validInjection(input)) return undefined;
    return this.crewUses.prepareProgram(input, request, capture);
  }

  prepareElsewhere(
    use: ElsewhereUse,
    request: string,
    expires: number,
    asker?: UseAsker,
  ): Promise<Prepared> {
    return this.preparingFound(use.facts.env, request, () =>
      this.crewUses.prepareElsewhere(use, request, expires, asker),
    );
  }

  prepareBringElsewhere(use: ElsewhereUse, request: string): Promise<Prepared> {
    return this.crewUses.prepareBringElsewhere(use, request);
  }

  /**
   * Reads a secret entry from either the sealed vault or the separate links
   * store. A field the crew found has an entry before any link is written, and
   * a link the app made is the crew's only while its vault is shared.
   */
  private async anyEntry(
    ready: Pick<Ready, "vault" | "links">,
    ref: string,
  ): Promise<VaultEntry | LinkEntry | undefined> {
    const kept = await ready.vault.entry(ref);
    if (kept) return kept;
    const opened = await ready.links.open(ref);
    if (opened)
      return opened.entry.found && !this.vaultSearch.shows(opened.target)
        ? { ...opened.entry, discoverable: false }
        : opened.entry;
    const target = this.vaultSearch.found(ref);
    return target && foundEntry(ref, target);
  }

  /** A linked field as a card names it: with its section, where it is in one. */
  async sectionedField(ref: string, fieldName: string): Promise<string> {
    const section = (await this.ready?.links.open(ref))?.target.sectionName;
    return section ? `${section} / ${fieldName}` : fieldName;
  }

  private async linkedRef(target: LinkedSecretTarget): Promise<string | undefined> {
    const links = this.ready?.links;
    if (!links) return undefined;
    for (const entry of await links.list()) {
      if (entry.linked.connection !== target.connection) continue;
      const held = (await links.open(entry.ref))?.target;
      if (
        held?.vaultId === target.vaultId &&
        held.itemId === target.itemId &&
        held.fieldId === target.fieldId &&
        held.sectionId === target.sectionId
      )
        return entry.ref;
    }
    return undefined;
  }

  /** Seals the link for each found field a use names, so the use reads it like any other. */
  private async holdFound(env: Record<string, string>, request: string): Promise<void> {
    if (!this.ready) return;
    const { links, vault } = this.ready;
    for (const ref of new Set(Object.values(env))) {
      await this.change(async () => {
        if (!(await this.custodyCurrent()) || (await vault.entry(ref))) return;
        let entry = await links.entry(ref);
        const target = entry ? undefined : this.vaultSearch.found(ref);
        if (target)
          entry = await links.put(ref, target.itemName, target, {
            discoverable: true,
            found: true,
          });
        if (!entry?.found) return;
        const holders = this.foundHolders.get(ref) ?? new Set();
        this.foundHolders.set(ref, holders.add(request));
      });
    }
  }

  /**
   * Removes the link the app made once no use of it reached a program and
   * nothing still names it: a waiting use, a saved decision or an Always
   * allowed setting. Without `request`, every such link, as at start.
   */
  async dropUnusedFound(request?: string): Promise<void> {
    // Most uses hold no found link, and take no change lock to say so.
    if (request && ![...this.foundHolders.values()].some((holders) => holders.has(request))) return;
    if (!request && !(await this.ready?.links.list())?.some((entry) => entry.found)) return;
    await this.change(async () => {
      if (!this.ready || this.retired || !(await this.custodyCurrent())) return;
      const { links, authority, journal } = this.ready;
      const held = new Set<string>();
      for (const [ref, holders] of this.foundHolders) {
        if (request) holders.delete(request);
        if (holders.size > 0) held.add(ref);
        else this.foundHolders.delete(ref);
      }
      const named = new Set(namedSecrets(authority.authority));
      for (const item of journal.history())
        if (item.state === "completed" || item.state === "unknown")
          for (const ref of item.secrets) named.add(ref);
      for (const entry of await links.list()) {
        if (!entry.found || held.has(entry.ref) || named.has(entry.ref)) continue;
        await this.secretWrites.write(entry.ref, () => links.remove(entry.ref));
      }
    });
  }

  /**
   * The card's run bound again in place, for its first run under the task or
   * project yes the card gives: the same facts and operation key, or nothing,
   * and the use ends invalidated, as a run that changed after its card does.
   */
  private async boundInPlace(
    shown: PreparedRecipient,
    bind: () => Promise<PreparedRecipient | RecipientRefusal | undefined>,
  ): Promise<PreparedRecipient | undefined> {
    const placed = await bind();
    if (!placed || "refused" in placed) return undefined;
    if (placed.operation === shown.operation && canonical(placed.facts) === canonical(shown.facts))
      return placed;
    await placed.dispose().catch(() => undefined);
    return undefined;
  }

  /**
   * Whether this use, approved for its task or project, starts where it is:
   * a computer that runs work binds it again in place when it takes the
   * values (docs/secrets.md, "Allow for this task").
   */
  startsInPlace(request: string): boolean {
    return this.firstInPlace.has(request);
  }

  prepareBrokered(...use: Parameters<BrokeredUses["prepareBrokered"]>) {
    return this.brokered.prepareBrokered(...use);
  }

  async authenticate(
    request: string,
    digest: string,
    expires: number,
    proof: unknown,
  ): Promise<boolean> {
    const ready = this.ready;
    if (!ready) return false;
    const epoch = this.readEpoch;
    let device: string | undefined;
    const broker = this.brokered.get(request);
    const localRead =
      broker?.description.shortReadEligible === true &&
      ready.local.consume(
        proof,
        `short-read:${request}`,
        this.confirmations.shortReadDigest(digest),
      );
    const script = this.described.get(request);
    const eligible = !localRead && script?.forTask !== undefined;
    const localTask = eligible
      ? ready.local.consume(
          proof,
          `task-use:${request}`,
          this.confirmations.taskUseDigest(request, digest),
        )
      : false;
    const project = eligible ? this.offersProject(request) : undefined;
    const localProject =
      !localTask && project
        ? ready.local.consume(
            proof,
            `project-use:${request}`,
            this.confirmations.projectUseDigest(request, digest),
          )
        : false;
    const local =
      localRead ||
      localTask ||
      localProject ||
      ready.local.consume(proof, `use:${request}`, digest);
    // A device's signed task yes is the same grant as this computer's own
    // (INF-10968's plan, part 3): only for a use the owner marked eligible.
    let forTask = localTask;
    let forProject = localProject;
    const remoteRead = broker?.description.shortReadEligible
      ? ready.remote.spendKind(proof, request, digest, "short")
      : undefined;
    const shortRead = localRead || remoteRead !== undefined;
    if (!local) {
      const authority = ready.authority.authority;
      const deviceTask = eligible ? ready.remote.spendTask(proof, request, digest) : undefined;
      forTask = deviceTask !== undefined;
      const deviceProject = project
        ? ready.remote.spendKind(proof, request, digest, "project")
        : undefined;
      forProject = deviceProject !== undefined;
      device =
        remoteRead ??
        ready.remote.spendKind(proof, request, digest, "always") ??
        deviceTask ??
        deviceProject ??
        ready.remote.spend(proof, request, digest) ??
        ready.remote.consume(proof, {
          home: authority.home,
          request,
          digest,
          devices: authority.devices,
        });
      if (!device) return false;
    }
    try {
      await ready.journal.append({
        kind: "approved",
        request,
        method: local ? "local" : "remote",
        ...(device ? { device } : {}),
        ...(forProject && project ? { project: project.id } : {}),
      });
    } catch {
      return false;
    }
    if (script?.asks) {
      const refs = script.secrets.map((one) => one.ref);
      if (forTask || forProject) this.yeses.past.lasting(script.asks.task, refs);
      else this.yeses.past.once(script.asks.task, refs);
    }
    if (shortRead && broker) {
      if (epoch !== this.readEpoch || this.now() >= expires) return false;
      broker.permission = this.readAccess.grant({
        key: broker.key,
        label: broker.description.facts.label,
        destination: broker.description.facts.destination,
        secrets: broker.description.secrets.map((secret) => secret.ref),
      });
      broker.permissionEpoch = epoch;
      broker.permissionExpires = this.readAccess.find(broker.key)?.expires;
    }
    if (forTask && script?.forTask) {
      const program = script.facts.interpreter ?? script.facts.executable;
      const records = this.forTaskRecords.get(request);
      if (!records || !(await this.stillSaved(ready, records)) || this.recovering || this.retired)
        return false;
      this.yeses.grantTask({
        task: script.forTask,
        // A run on a computer that runs work is allowed there only.
        ...(script.computer ? { computer: { ...script.computer } } : {}),
        program: { path: program.path, sha256: program.sha256 },
        secrets: records,
      });
      // A yes that could not be saved still holds until Miko Crew stops.
      await this.yeses.saveTasks();
      // The captain's choice on INF-7917's plan: the run on the card starts
      // where it is too, as the later runs this allowance covers do.
      this.firstInPlace.add(request);
    }
    if (forProject && project) {
      const records = this.forTaskRecords.get(request);
      if (!records || !(await this.stillSaved(ready, records)) || this.recovering || this.retired)
        return false;
      // Granted once the run began (`offerUse`), so a use that never starts saves nothing.
      this.forProjectGrants.set(request, project);
      this.firstInPlace.add(request);
    }
    return true;
  }

  /**
   * Whether each record is still the one saved. The revision is compared too:
   * a secret removed and added again under its reference starts at version 1
   * again, so a version alone can name a record the card never showed.
   */
  private async stillSaved(ready: Ready, records: readonly TaskUseSecret[]): Promise<boolean> {
    for (const record of records) {
      const entry = await this.anyEntry(ready, record.ref);
      if (
        !entry?.discoverable ||
        entry.version !== record.version ||
        entry.revision !== record.revision
      )
        return false;
    }
    return true;
  }

  // Trusted controller only. None of what follows is reachable from the agent facade.

  describeBrokered(request: string): BrokerUseDescription | undefined {
    return this.brokered.describeBrokered(request);
  }

  takeBrokerResult(request: string): unknown {
    return this.brokered.takeBrokerResult(request);
  }

  readPermissions(): ReadPermission[] {
    return this.readAccess.list();
  }

  /** The task allowances held now, for Settings. */
  taskAllowances(): (TaskUse | WiderTaskUse)[] {
    return this.yeses.tasks.list();
  }

  endTaskAllowance(which: { id: string } | { task: string }) {
    return this.yeses.endTask(which);
  }

  endClosedTaskAllowances(closed: (task: string, since: number) => boolean): Promise<void> {
    return this.yeses.endClosedTasks(closed);
  }

  /** The project yeses held now, for Settings. */
  projectYeses(): ProjectUse[] {
    return this.yeses.projects.list();
  }

  endProjectYes(id: string) {
    return this.yeses.endProject(id);
  }

  endRemovedProjects(removed: (project: string) => boolean): Promise<boolean> {
    return this.yeses.endRemovedProjects(removed);
  }

  confirmTaskUse(
    request: string,
    digest: string,
    expires: number,
    reason: ConfirmReason,
  ): Promise<LocalProof | undefined> {
    return this.confirmations.confirmTaskUse(request, digest, expires, reason);
  }

  confirmProjectUse(
    request: string,
    digest: string,
    expires: number,
    reason: ConfirmReason,
  ): Promise<LocalProof | undefined> {
    return this.confirmations.confirmProjectUse(request, digest, expires, reason);
  }

  endReadAccess(id?: string): void {
    this.readEpoch += 1;
    this.readAccess.end(id);
  }

  confirmShortRead(
    request: string,
    digest: string,
    expires: number,
    reason: ConfirmReason,
  ): Promise<LocalProof | undefined> {
    return this.confirmations.confirmShortRead(request, digest, expires, reason);
  }

  /** The checked facts of a waiting use, for the trusted approval screen. */
  describe(request: string): UseDescription | undefined {
    const description = this.described.get(request);
    return description ? structuredClone(description) : undefined;
  }

  /** Metadata for the trusted Settings view, including hidden entries and linked credentials. */
  async metadata(): Promise<(VaultEntry | LinkEntry)[]> {
    if (this.retired) return [];
    try {
      const vaultEntries = (await this.ready?.vault.list()) ?? [];
      const linkEntries = (await this.ready?.links.list()) ?? [];
      if (this.retired) return [];
      return [...vaultEntries, ...linkEntries].sort((a, b) => a.ref.localeCompare(b.ref));
    } catch (error) {
      // A read already in flight can meet retirement's cleared derived keys.
      if (this.retired) return [];
      throw error;
    }
  }

  /**
   * Whether a native authority write whose outcome is unknown retired this
   * owner (docs/secrets.md, "Protected rules"): unlocking cannot bring it
   * back, and only Miko Crew's next start reconciles the write.
   */
  needsRestart(): boolean {
    return this.unsettled;
  }

  /** Whether this computer's store gave no answer the last time anything asked it. */
  silent(): boolean {
    return this.options.custody.silent?.() ?? false;
  }

  /** Report a lock or a replaced root without opening a new owner or changing system locking. */
  async status(): Promise<SecretsAvailability> {
    if (this.recovering || this.retired) return "unavailable";
    if (!this.ready) return this.availability;
    try {
      const read = await this.ready.home.custody.read("root");
      if (read.kind !== "value") return read.kind === "absent" ? "lost" : read.kind;
      const same = sha256(read.bytes).slice(0, 16) === this.ready.keys.fingerprint;
      read.bytes.fill(0);
      return this.retired || this.recovering ? "unavailable" : same ? "available" : "lost";
    } catch {
      return "unavailable";
    }
  }

  /**
   * What the store lacks before Secrets can keep anything here, read without
   * a prompt: only while `status` reads uninitialized or unavailable, so a
   * store holding the root key is never asked. A caller that just read
   * `status` passes it, sparing a second native read of the root key.
   */
  async setup(state?: SecretsAvailability): ReturnType<NonNullable<SecretCustody["setup"]>> {
    if (!this.options.custody.setup) return undefined;
    const now = state ?? (await this.status().catch(() => "unavailable" as const));
    if (now !== "uninitialized" && now !== "unavailable") return undefined;
    return this.options.custody.setup().catch(() => undefined);
  }

  confirmUse(
    request: string,
    digest: string,
    expires: number,
    reason: ConfirmReason,
  ): Promise<LocalProof | undefined> {
    return this.confirmations.confirmUse(request, digest, expires, reason);
  }

  confirmUseAndAuthority(
    use: { request: string; digest: string; expires: number },
    authority: { digest: string; expires: number },
    reason: ConfirmReason,
  ): Promise<{ use: LocalProof; authority: LocalProof } | undefined> {
    return this.confirmations.confirmUseAndAuthority(use, authority, reason);
  }

  confirmUses(
    uses: readonly { request: string; digest: string; expires: number }[],
    kind: "once" | "task" | "project",
    reason: ConfirmReason,
    authority?: { digest: string; expires: number },
  ): Promise<{ uses: LocalProof[]; authority?: LocalProof } | undefined> {
    return this.confirmations.confirmUses(uses, kind, reason, authority);
  }

  /**
   * One device's signature over several waiting uses (docs/secrets.md,
   * "Remote decisions"): a proof for each, in order, that `approve` passes
   * once for that use, granting its task's or project's yes too for one of
   * those, or none when the signature does not cover exactly these uses with their
   * kept challenges; a device removed or set up again since it read them
   * signs nothing that passes.
   */
  async confirmRemoteUses(
    decision: RowsDecision,
    uses: readonly { request: string; digest: string }[],
    computer?: string,
  ) {
    const ready = this.ready;
    if (!ready) return undefined;
    const keys = decision.kind === "always" ? await this.metadata() : [];
    if (this.ready !== ready) return undefined;
    const checked = checkSignedUses(this, ready.remote, decision, uses, keys, computer);
    if (!checked) return undefined;
    const { proofs, refs, authority } = checked;
    if (decision.kind !== "always" || !computer) return { proofs, refs };
    // Bind the setting to the signed uses before starting any program. A concurrent
    // authority write, including removing this device, invalidates the whole save.
    const next = ready.authority.allowKeys(refs, computer, keys);
    const epoch = this.materialEpoch;
    const save = () =>
      this.writeAuthority(
        next,
        (current) =>
          current === ready &&
          this.standing() &&
          epoch === this.materialEpoch &&
          this.authorizationCurrent(authority.revision) &&
          ready.remote.launchedAlways(proofs),
      );
    return { proofs, refs, save };
  }

  /** The nonce an enrolled device signs with its decision on this use. */
  challenge(
    request: string,
    digest: string,
    expires: number,
  ): { nonce: string; expires: number; home: string } | undefined {
    const ready = this.ready;
    if (!ready || (!this.described.has(request) && !this.brokered.has(request))) return undefined;
    const challenge = ready.remote.challenge(request, digest, expires);
    return challenge ? { ...challenge, home: ready.authority.authority.home } : undefined;
  }

  authority(): Authority | undefined {
    return this.ready?.authority.authority;
  }

  /** The enrolled devices that can sign a decision now; a key with no paired device always can. */
  approvers(): Authority["devices"] {
    const approves = this.options.approves;
    return (this.authority()?.devices ?? []).filter(
      (device) => device.paired === undefined || !approves || approves(device.paired),
    );
  }

  /** The next revision and the digest the captain approves before it is saved. */
  proposeAuthority(next: AuthorityChange): { authority: Authority; digest: string } | undefined {
    return this.ready?.authority.proposal(next);
  }

  async confirmAuthority(
    digest: string,
    expires: number,
    reason: string,
  ): Promise<LocalProof | undefined> {
    return this.ready?.local.confirm("authority", digest, expires, reason);
  }

  proposeAuthorityAddition(
    ref: string,
    paired: string,
    expires: number,
    permitted: () => boolean,
    entries: DecisionEntries,
  ) {
    const addition = this.ready?.authority.addition(ref, paired, expires, this.now, entries);
    if (!addition) return undefined;
    const epoch = this.materialEpoch;
    return {
      challenge: addition.challenge,
      save: async (proof: RemoteDecision | undefined) =>
        (await this.writeAuthority(
          addition.authority,
          () =>
            permitted() &&
            this.standing() &&
            epoch === this.materialEpoch &&
            addition.consume(proof),
        )) === "stored",
    };
  }

  /**
   * A removal, or with `only.grants` one secret's Always allowed change, or
   * with `only.vaults` the searched vaults, signed
   * by an enrolled approving device. A `bound` credential is rechecked before
   * the signature is spent.
   */
  proposeAuthorityRemoval(
    next: AuthorityChange,
    paired: string,
    expires: number,
    only?:
      | { grants: true; bound?: { ref: string; version: number; revision?: string } }
      | { vaults: true },
  ) {
    const authority = this.ready?.authority;
    const removal = !only
      ? authority?.removal(next, paired, expires, this.now)
      : "vaults" in only
        ? authority?.vaultsChange(next, paired, expires, this.now)
        : authority?.grantChange(next, paired, expires, this.now);
    if (!removal) return undefined;
    return {
      challenge: removal.challenge,
      save: async (proof: RemoteDecision | undefined) =>
        (await this.writeAuthority(
          removal.authority,
          () => removal.consume(proof),
          only && "grants" in only ? only.bound : undefined,
        )) === "stored",
    };
  }

  proposeEnrollment(next: AuthorityChange, controller: string, expires: number) {
    const signed = this.ready?.authority.signedEnrollment(next, controller, expires, this.now);
    if (!signed) return undefined;
    return {
      challenge: signed.challenge,
      save: async (proof: RemoteDecision | undefined, active: () => boolean) =>
        (await this.writeAuthority(signed.authority, () => active() && signed.consume(proof))) ===
        "stored",
    };
  }

  /** The unsigned exception can close while the card is open or queued,
   * even without a new revision (local confirmation or control can return). */
  async saveEnrollmentConfirmedOn(
    next: Pick<Authority, "rules" | "devices">,
    controller: string,
    revision: number,
    allowed: (homeConfirms: boolean) => boolean,
  ) {
    const proposal = this.ready?.authority.enrollment(next, controller);
    if (!proposal) return "refused";
    return this.writeAuthority(
      proposal.authority,
      async ({ authority }) =>
        authority.authority.revision === revision && allowed(await this.canConfirm()),
    );
  }

  async saveAuthority(
    authority: Authority,
    proof: unknown,
    /** The credential the confirmed change names; a replaced or rewritten one refuses it before the proof is spent. */
    bound?: { ref: string; version: number; revision?: string },
  ) {
    return this.writeAuthority(
      authority,
      ({ local }) => local.consume(proof, "authority", sha256(canonical(authority))),
      bound,
    );
  }

  private async writeAuthority(
    authority: Authority,
    authorize: (ready: Ready) => boolean | Promise<boolean>,
    bound?: { ref: string; version: number; revision?: string },
  ) {
    return this.change(async () => {
      const ready = this.ready;
      if (!ready || !(await this.custodyCurrent())) return "unavailable";
      // No write sets a secret to Always allowed, whoever asks or signs; one
      // already saved is kept as it is.
      const held = ready.authority.authority.alwaysAllowed ?? [];
      if (!this.widerApprovals && authority.alwaysAllowed?.some((ref) => !held.includes(ref)))
        return "refused";
      if (bound) {
        const still = await this.anyEntry(ready, bound.ref);
        if (
          !still?.discoverable ||
          still.version !== bound.version ||
          ("revision" in still ? still.revision : undefined) !== bound.revision
        )
          return "refused";
      }
      if (!(await authorize(ready))) return "refused";
      try {
        const allowed = ready.authority.authority.alwaysAllowed ?? [];
        const saved = await ready.authority.save(authority);
        if (saved === "stored") {
          this.endReadAccess();
          for (const ref of ready.authority.authority.alwaysAllowed ?? [])
            if (!allowed.includes(ref)) this.yeses.past.always(ref);
        }
        return saved;
      } catch (error) {
        this.uncertainWrite();
        throw error;
      }
    });
  }

  /** A record write that threw: the native head may have moved, so reopening must reconcile the pending record. */
  private uncertainWrite(): void {
    this.retired = true;
    this.unsettled = true;
    // Retired, this owner runs nothing more; no one ended the task and
    // project yeses, so the next start finds them saved.
    this.endReadAccess();
  }

  check(input: UseCheckInput, asker?: UseAsker, leave?: AbortSignal): Promise<UseCheck> {
    return this.checks.check(input, asker, leave);
  }

  checkElsewhere(
    computer: UseComputer,
    facts: RecipientFacts,
    asker?: UseAsker,
    checkedAgain?: readonly string[],
    leave?: AbortSignal,
  ): Promise<ElsewhereCheck> {
    return this.checks.checkElsewhere(computer, facts, asker, checkedAgain, leave);
  }

  rehearse(input: UseCheckInput): ReturnType<UseChecks["rehearse"]> {
    return this.checks.rehearse(input);
  }

  /** Trusted secure entry's write. Never an agent operation, and there is no reveal. */
  async putSecret(
    ref: string,
    label: string,
    value: Buffer,
    options: SecretMetadataInput & {
      expectedVersion?: number;
      expectedRevision?: string | null;
    } = {},
  ): Promise<VaultEntry | undefined> {
    return this.change(async () => {
      const vault = this.ready?.vault;
      if (!(await this.custodyCurrent()) || !vault) return undefined;
      if (await this.ready?.links.entry(ref)) return undefined;
      const previous = await vault.entry(ref);
      if (
        (options.expectedVersion !== undefined &&
          options.expectedVersion !== (previous?.version ?? 0)) ||
        (options.expectedRevision !== undefined &&
          options.expectedRevision !== (previous?.revision ?? null))
      )
        return undefined;
      if (!(await sourceCurrent(vault, options.source))) return undefined;
      // The epoch voids an approval being saved; secretWrites ends uses of this secret, even at a reused version.
      this.materialEpoch += 1;
      this.endReadAccess();
      // Only this secret leaves the yeses naming it; another secret's write, such as a sign-in renewing its token, leaves them.
      this.yeses.endReplaced(ref);
      return this.secretWrites.write(ref, async () => {
        await this.yeses.save();
        const put = { ref, label, value, options, previous };
        return putWithCopies(vault, put, this.secretWrites, this.options.copiesReplaced);
      });
    });
  }

  /** Trusted link write from the captain's window. Sealed in `links/`, never `values/`. */
  async putLink(
    ref: string,
    label: string,
    target: LinkedSecretTarget,
    options: {
      discoverable?: boolean;
      environment?: string;
      expectedVersion?: number;
      expectedRevision?: string | null;
      found?: true;
    } = {},
  ): Promise<LinkEntry | undefined> {
    return this.change(async () => {
      if (!(await this.custodyCurrent())) return undefined;
      const source = this.linkedSources.get(target.source);
      if (source?.connection && source.connection() !== target.connection) return undefined;
      if (await this.ready?.vault.entry(ref)) return undefined;
      const previous = await this.ready?.links.entry(ref);
      if (
        (options.expectedVersion !== undefined &&
          options.expectedVersion !== (previous?.version ?? 0)) ||
        (options.expectedRevision !== undefined &&
          options.expectedRevision !== (previous?.revision ?? null))
      )
        return undefined;
      this.materialEpoch += 1;
      this.endReadAccess();
      this.yeses.endReplaced(ref);
      return this.secretWrites.write(ref, async () => {
        await this.yeses.save();
        return this.ready?.links.put(ref, label, target, options);
      });
    });
  }

  /** Stop sharing one linked credential. Invalidates waiting uses and task allowances for it. */
  async forgetLink(
    ref: string,
    expectedVersion?: number,
    expectedRevision?: string,
  ): Promise<boolean> {
    return this.change(async () => {
      if (!(await this.custodyCurrent())) return false;
      const current = await this.ready?.links.entry(ref);
      if (!current) return false;
      if (
        (expectedVersion !== undefined && current.version !== expectedVersion) ||
        (expectedRevision !== undefined && current.revision !== expectedRevision)
      )
        return false;
      this.materialEpoch += 1;
      this.endReadAccess();
      this.yeses.endReplaced(ref);
      return this.secretWrites.write(ref, async () => {
        await this.yeses.save();
        await this.ready?.links.remove(ref);
        return true;
      });
    });
  }

  /** Disconnect: removes every linked credential belonging to `connection`. */
  async forgetLinksForConnection(connection: string): Promise<string[]> {
    return this.change(async () => {
      if (!(await this.custodyCurrent()) || !this.ready) return [];
      const removed = await this.ready.links.removeByConnection(connection);
      if (removed.length > 0) {
        this.materialEpoch += 1;
        this.endReadAccess();
        for (const ref of removed) {
          this.yeses.endReplaced(ref);
          await this.secretWrites.write(ref, async () => {});
        }
        await this.yeses.save();
      }
      return removed;
    });
  }

  /**
   * A link whose connection this home does not have follows the one it does:
   * a restored backup's 1Password is connected again here, under a reference
   * of its own, and the link still names its exact vault, item and field
   * there. A link a saved Allow or an Always allowed rule names stays where it was, since a kept yes
   * never reaches another connection.
   */
  async rejoinLinks(): Promise<string[]> {
    return this.change(async () => {
      if (!(await this.custodyCurrent()) || !this.ready) return [];
      const { links, authority } = this.ready;
      const rejoined: string[] = [];
      for (const { ref } of await links.list()) {
        const opened = await links.open(ref);
        if (!opened) continue;
        const connection = this.linkedSources.get(opened.target.source)?.connection?.();
        if (!connection || connection === opened.target.connection) continue;
        if (
          authority.authority.rules.some(
            (rule) => rule.effect === "allow" && rule.secret === ref,
          ) ||
          authority.authority.grants?.some((grant) => grant.secret === ref)
        )
          continue;
        this.materialEpoch += 1;
        this.endReadAccess();
        this.yeses.endReplaced(ref);
        await this.secretWrites.write(ref, async () => {
          await this.yeses.save();
          await links.put(ref, opened.entry.label, { ...opened.target, connection });
        });
        rejoined.push(ref);
      }
      return rejoined;
    });
  }

  async forgetSecret(
    ref: string,
    expectedVersion?: number,
    expectedRevision?: string,
  ): Promise<boolean> {
    return this.change(async () => {
      if (!(await this.custodyCurrent())) return false;
      const current = await this.ready?.vault.entry(ref);
      if (
        (expectedVersion !== undefined && current?.version !== expectedVersion) ||
        (expectedRevision !== undefined && current?.revision !== expectedRevision)
      )
        return false;
      this.materialEpoch += 1;
      this.endReadAccess();
      this.yeses.endReplaced(ref);
      return this.secretWrites.write(ref, async () => {
        await this.yeses.save();
        await this.ready?.vault.remove(ref);
        return true;
      });
    });
  }

  backupRecovery(
    write: ((files: RecoveryFiles) => Promise<RecoverySave>) | RecoveryWindow,
  ): Promise<RecoveryBackup> {
    return this.sealing.backupRecovery(write);
  }

  /** As Miko Crew stops: ends each open system prompt (`LocalApprovals.stop`). */
  stopConfirming(): void {
    this.ready?.local.stop();
  }

  /** Whether this computer can confirm the person now; a headless start cannot. */
  async canConfirm(): Promise<boolean> {
    try {
      return (await this.options.authentication?.available()) === true;
    } catch {
      return false;
    }
  }

  /** Whether it cannot because this person's account has no password (`FreshAuthentication.lacksPassword`). */
  async lacksPassword(): Promise<boolean> {
    try {
      return (await this.options.authentication?.lacksPassword?.()) === true;
    } catch {
      return false;
    }
  }

  copyValue(
    ref: string,
    shown: { version: number; revision: string },
    reason: (label: string) => string,
    write: (value: Buffer) => Promise<boolean>,
  ) {
    return this.copies.copyValue(ref, shown, reason, write);
  }

  pairedCopy(
    paired: string,
    input: PairedCopyInput,
    active?: () => boolean,
  ): Promise<PairedCopyAnswer> {
    return this.copies.pairedCopy(paired, input, active);
  }

  sealedState(): Promise<{ home: string; revisions: string[] } | undefined> {
    return this.sealing.sealedState();
  }

  sealForStandbys<T>(
    seal: (files: SealedForCopies, home: string, locks: StandbyLockEntry[]) => T,
  ): Promise<T | "unavailable"> {
    return this.sealing.sealForStandbys(seal);
  }

  standbyLocks(): Promise<StandbyLockEntry[] | "unset" | undefined> {
    return this.confirmedLocks.list();
  }

  trustStandbyLocks(file: readonly StandbyLockEntry[]): Promise<StandbyLockEntry[] | undefined> {
    return this.confirmedLocks.trust(file);
  }

  /** No read access ends: the rules and devices stay as they were. */
  saveStandbyLocks(locks: readonly StandbyLockEntry[]): Promise<boolean> {
    return this.confirmedLocks.save(locks);
  }

  confirmMove(
    move: string,
    lock: { device: string; key: string; pq?: string },
    reason: string,
    remote?: Parameters<RecoverySealing["confirmMove"]>[3],
  ): Promise<"confirmed" | "refused" | "unavailable"> {
    return this.sealing.confirmMove(move, lock, reason, remote);
  }

  endMove(move: string): void {
    this.sealing.endMove(move);
  }

  sealForMove<T>(move: string, seal: MoveSeal<T>): Promise<T | "unavailable"> {
    return this.sealing.sealForMove(move, seal);
  }

  /**
   * A home started from a copy takes the values sealed to this computer's own
   * lock (docs/devices.md, "Secrets on a computer that keeps a copy"): the
   * archive opens only with the key that lock opened, and becomes a new home
   * of Secrets exactly as a restore does - a fresh root, no saved decisions
   * and no approving devices. The links sealed beside the archive come with
   * it; links that do not open with it refuse the whole file, as a damaged
   * archive does. Where Secrets here hold none of their own it
   * asks no confirmation, since the captain confirmed this computer's lock on
   * it when it was named; replacing values this computer keeps (`replaceOwn`)
   * asks a fresh confirmation, as a restore does. The one exception to the
   * empty start is a move's: `files.carried` names the approving devices
   * sealed beside the archive and this computer's lock, which opened it, and
   * the new home starts with them only when they were sealed for that very
   * lock (docs/devices.md, "Approving devices in a move").
   */
  adoptStandby(
    files: StandbyFiles,
    pause: () => Promise<(() => void) | undefined>,
    replaceOwn = false,
  ): Promise<RecoveryRestore> {
    return this.replaceHome({ operation: "standby", files, replaceOwn }, pause);
  }

  restoreRecovery(
    source: RecoveryFiles | RecoveryWindow,
    pause: () => Promise<(() => void) | undefined>,
  ): Promise<RecoveryRestore> {
    return this.replaceHome(
      "archive" in source
        ? { operation: "restore-recovery", files: source }
        : { operation: "restore-recovery", window: source },
      pause,
    );
  }

  /** Starting over keeps history only when the old root can still authenticate it. */
  startOver(
    pause: () => Promise<(() => void) | undefined>,
    window?: RecoveryWindow,
  ): Promise<SecretsStartOver> {
    return this.change(async () => {
      if (this.retired) return "unavailable";
      const reading = await this.status();
      if (reading === "available" || reading === "uninitialized") return "unneeded";
      if (
        reading === "locked" ||
        (reading === "unavailable" &&
          (window || !canReplaceSeal(this.options.custody.seal?.state())))
      )
        return reading;
      const result = await this.replace({ operation: "start-over", window }, pause);
      return result === "restored" ? "started" : result === "invalid" ? "unavailable" : result;
    });
  }

  private replaceHome(input: Replacement, pause: () => Promise<(() => void) | undefined>) {
    // Take a private copy before joining the writer queue; the picker still owns its buffers.
    if ("files" in input)
      input.files = {
        ...input.files,
        archive: Buffer.from(input.files.archive),
        key: Buffer.from(input.files.key),
      };
    return this.change(() => this.replace(input, pause)).finally(() => {
      if ("files" in input) {
        input.files.archive.fill(0);
        input.files.key.fill(0);
      }
    });
  }

  private async replace(
    input: Replacement,
    pause: () => Promise<(() => void) | undefined>,
  ): Promise<RecoveryRestore> {
    if (this.retired) return "unavailable";
    try {
      return await replaceSecretHome(input, {
        dir: this.options.dir,
        custody: this.options.custody,
        authentication: this.options.authentication,
        now: this.now,
        ready: this.ready,
        current: () => this.custodyCurrent(),
        pause,
        busy: () => this.brokered.holdsResults(),
        begin: () => {
          this.recovering = true;
          this.recoveries += 1;
          this.materialEpoch += 1;
          this.endReadAccess();
          this.yeses.endAll();
        },
        retire: () => {
          this.retired = true;
          this.ready?.keys.destroy();
          this.described.clear();
          this.forTaskRecords.clear();
          this.forProjectGrants.clear();
          this.brokered.clear();
        },
      });
    } finally {
      this.recovering = false;
      // A replacement that did not happen still ended them (`begin`).
      if (!this.retired) await this.yeses.save();
    }
  }

  private change<T>(write: () => Promise<T>): Promise<T> {
    const next = this.mutation.then(write);
    this.mutation = next.catch(() => {});
    return next;
  }

  history(): HistoryItem[] {
    return this.ready?.journal.history() ?? [];
  }

  /** A bring's lines in the use journal (`bring.ts`): metadata only, never a value. */
  async journalBring(entry: JournalEntry): Promise<void> {
    if (!this.ready || this.retired || this.recovering)
      throw new Error("Secrets history is unavailable.");
    await this.ready.journal.append(entry);
  }

  async storageUse(): Promise<number> {
    let bytes = 0;
    for (const path of await secretHistoryFiles(this.options.dir)) bytes += (await stat(path)).size;
    return bytes;
  }

  exportHistory(): string | undefined {
    return this.ready?.journal.export();
  }

  async clearHistory(): Promise<"cleared" | "busy" | "unavailable"> {
    return this.change(async () => {
      if (this.retired || this.recovering) return "unavailable";
      if (!this.ready) return "unavailable";
      // All generations are removed inside the journal's writer turn, never
      // after a new request has been allowed to create the current file again.
      return this.ready.journal.clear(await secretHistoryFiles(this.options.dir));
    });
  }

  /**
   * Custody is read again at every consumption: a locked or replaced root stops the use.
   * `waits` is for a use: a store that gives no answer has refused nothing, so it
   * is asked again for up to CUSTODY_PATIENCE_MS.
   */
  private custodyCurrent(
    options: { waits?: boolean; leave?: AbortSignal | undefined } = {},
  ): Promise<boolean> {
    return countedCustody(async () => {
      const until = this.now() + CUSTODY_PATIENCE_MS;
      while (!(await this.custodyReads(options.leave))) {
        const over = this.recovering || this.retired || this.now() >= until;
        if (!options.waits || !this.silent() || over) return false;
        await new Promise((resolve) => setTimeout(resolve, CUSTODY_RETRY_MS));
      }
      return true;
    });
  }

  private async custodyReads(leave?: AbortSignal): Promise<boolean> {
    const ready = this.ready;
    if (!ready || this.recovering || this.retired) return false;
    try {
      const read = await ready.home.custody.read("root", leave);
      if (read.kind !== "value") return false;
      const same = sha256(read.bytes).slice(0, 16) === ready.keys.fingerprint;
      read.bytes.fill(0);
      return same && !this.retired && !this.recovering;
    } catch {
      return false;
    }
  }
}
