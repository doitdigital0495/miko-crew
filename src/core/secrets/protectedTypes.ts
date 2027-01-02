import type { FreshAuthentication } from "./approvals";
import type { SecretBroker } from "./brokers";
import type { SecretCustody } from "./custody";
import type { RunEnvironment } from "./insideRecipient";
import type { LinkedSecretSource } from "./linkedSource";
import type { YesProject } from "./projectUses";
import type { ProtectedSecrets } from "./protected";
import type { WorkingCopy } from "./recipient";

export type ProtectedSecretsOptions = {
  /** The owner's private folder, outside every project: `<userData>/secrets`. */
  dir: string;
  /** Where each use's private folder is made (`homeSecretRunsDir`); absent, inside `dir`. */
  runsDir?: string;
  custody: SecretCustody;
  /** Absent on a computer that cannot confirm the person (a headless start): human Allow waits. */
  authentication?: FreshAuthentication;
  /** The host environment a recipient's few base variables come from (`hostEnv`). */
  environment: () => NodeJS.ProcessEnv;
  now?: () => number;
  /** Trusted consumer adapters, supplied as code by composition, never from agent or saved input. */
  brokers?: readonly SecretBroker[];
  /** Trusted linked credential sources (e.g. 1Password), supplied as code by composition only. */
  linkedSources?: readonly LinkedSecretSource[];
  /** A task's app-made working copy here, and on the computer that runs work it is placed on, so
   * a saved decision follows the project (docs/secrets.md, "A decision that follows the project"). */
  workingCopy?: (task: string) => WorkingCopy | undefined;
  placedCopy?: (task: string, computer: string) => WorkingCopy | undefined;
  /**
   * The key of the project a task belongs to, from the task's own record and
   * never the request, so Always allowed covers the crew's runs inside the
   * projects the person picked (docs/secrets.md, "Always allowed").
   */
  projectKeyOf?: (task: string) => string | undefined;
  /** Whether two tasks are of one project, for how many others were allowed the same today (`whySecretAsks`). */
  sameProject?: (task: string, other: string) => boolean;
  /**
   * The project a task is in now, read from the task's record at each
   * question and never from a request (docs/secrets.md, "For this project"),
   * so a moved task follows its new project. None for a task in no project
   * that could hold a yes: no project's, or one since removed.
   */
  projectOf?: (task: string) => YesProject | undefined;
  /**
   * The environment a task's programs run in here, none for a task in a
   * working copy (docs/secrets.md, "In a task's environment"). It throws for
   * one that is not open, so its run never starts on the computer instead.
   */
  environmentOf?: (task: string) => Promise<RunEnvironment | undefined>;
  /**
   * Whether the paired device an enrolled key came from may still approve
   * (`approvesSecretUses`): a computer whose Can control your first mate is
   * off keeps its key but its window is refused, so it is never named as where
   * to allow (docs/secrets.md, "Saved decisions"). Absent, every key counts.
   */
  approves?: (paired: string) => boolean;
  /**
   * Create the root key when nothing was ever sealed here. Only the trusted
   * controller's first Add sets it; an ordinary start never creates custody.
   */
  initialize?: boolean;
};

export type RecoveryRestore =
  | "restored"
  | "refused"
  | "invalid"
  | "busy"
  | "changed"
  | "locked"
  | "unavailable"
  | "unknown";
/** What a move asks of the owner on the old home (docs/devices.md, "Secrets in a move"). */
export type MoveOwner = Pick<
  ProtectedSecrets,
  "canConfirm" | "confirmMove" | "sealForMove" | "endMove"
>;
/** A start-over's outcome; `unneeded` when storage does not read lost or tampered. */
export type SecretsStartOver =
  | "started"
  | "unneeded"
  | "refused"
  | "busy"
  | "changed"
  | "locked"
  | "unavailable"
  | "unknown";
