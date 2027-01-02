import type { KnownForgeHost } from "@shared/forge";
import type { SettingsStore } from "../storage/settingsStore";

/**
 * The managed-repo registry (decision D-8, fleet-root revision): local git
 * repos crewmates work on, each task in its own worktree. Setup and policy
 * and removal share the Settings/Firstmate action catalog. SQLite-backed so it survives restarts.
 *
 * The fleet root (userData/fleet) is the app-owned canonical home/index:
 * clone and init create real directories in the projects folder - the
 * fleet root itself unless the person chose another folder in Settings ->
 * Projects, in which case the fleet root links each new directory the way
 * it links an adopted one; adopt keeps an existing folder in place and
 * creates a fleet-root symlink to it (captain's call - adopted data never
 * moves). `path` is always the real working directory, so worktrees and
 * display never care which kind a repo is or where it sits.
 */

export type RepoRegistryOptions = {
  /**
   * Where the person's choice of projects folder is kept. Without it every
   * new project goes in the fleet root and the choice is refused.
   */
  settings?: Pick<SettingsStore, "getProjectsFolder" | "setProjectsFolder">;
  /**
   * The app's own data folder (userData). A projects folder is never inside
   * it: its working copies, sessions and fleet entries are the app's.
   */
  appDataDir?: string;
  /**
   * The hosts on the person's own server the app knows, with each one's
   * kind (`ForgeSignIns.knownHosts`): a new project there is stamped that
   * kind, the way github.com's is GitHub (`docs/forge.md`, "Hosts on your
   * own server").
   */
  knownHosts?: () => readonly KnownForgeHost[];
  /**
   * Reads the SSH config's host for each address's alias before a project's
   * host is stamped or shown (`readSshHostNames`, `docs/forge.md`, "An SSH
   * host alias"); absent, an alias reads as the reading already installed says.
   */
  readSshHosts?: (origins: readonly (string | null | undefined)[]) => Promise<void>;
  /**
   * Whether a runbook that is on offers batched pull requests
   * (`Runbooks.offers`); absent, the deliveries follow the host alone.
   */
  batchesOffered?: () => boolean;
  /** How long a new project's first commit waits on the person's signer; a local merge's limit when absent. */
  signingWaitMs?: number;
};
