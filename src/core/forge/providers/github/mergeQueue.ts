import { ForgeError, type HostQueuePlace, type MergeAnswer } from "../../forge";
import {
  DISABLE_AUTO_MERGE,
  ENABLE_AUTO_MERGE,
  type MutationAnswer,
  QUEUE_ENTRY_QUERY,
  QUEUE_PLACE_QUERY,
  type QueueEntryAnswer,
  type QueuePlaceAnswer,
  queueEntryOf,
  queuePlaceOf,
  refusalOf,
} from "./autoMerge";

/** What the merge queue asks of `GitHubForge`, which holds the sign-in. */
export type MergeQueueDoor = {
  /** The host as refusals name it. */
  place: string;
  repository: () => { owner: string; name: string };
  graphql: (query: string, variables: Record<string, unknown>) => Promise<unknown>;
};

/**
 * One repository's pull requests in GitHub's merge queue and auto-merge
 * (`./autoMerge.ts`, docs/forge.md, "The host's merge queue").
 */
export class GitHubMergeQueue {
  constructor(private readonly door: MergeQueueDoor) {}

  /**
   * Read first, so a pull request already queued or on auto-merge - the
   * project's own automation may have put it there - gets nothing more.
   * A GitHub without GraphQL or these fields (an Enterprise Server from
   * before merge queues) answers undefined, as a branch with no merge queue
   * does.
   */
  async autoMerge(
    number: number,
    label: string,
    headSha: string,
  ): Promise<MergeAnswer | undefined> {
    const entry = await this.readQueueEntry(number, label);
    if (!entry || entry.way === "merge") return undefined;
    if (entry.way === "already") return { queued: true };
    if (entry.head !== headSha)
      throw new ForgeError(
        "refused",
        `GitHub did not turn on auto-merge for ${label}: it is at ${entry.head}, not ${headSha}`,
        true,
      );
    const refused = refusalOf(
      (await this.door.graphql(ENABLE_AUTO_MERGE, {
        id: entry.id,
        head: headSha,
      })) as MutationAnswer,
      "enablePullRequestAutoMerge",
    );
    if (refused !== undefined)
      throw new ForgeError(
        "refused",
        `GitHub did not turn on auto-merge for ${label}${refused ? `: ${refused}` : ""}`,
      );
    return { queued: true };
  }

  /** `queueEntryOf` of the pull request; undefined from a GitHub that serves no GraphQL. */
  private async readQueueEntry(number: number, label: string) {
    try {
      return queueEntryOf(
        (await this.pullGraphql(QUEUE_ENTRY_QUERY, number)) as QueueEntryAnswer,
        (messages) =>
          new ForgeError(
            "transient",
            `${this.door.place} did not say whether ${label} goes through a merge queue${messages ? `: ${messages}` : ""}`,
          ),
      );
    } catch (caught) {
      // A GitHub that serves no GraphQL answers 404, as one without the
      // asynchronous merge does (`asyncMerge`).
      if (caught instanceof ForgeError && caught.failure === "not-found") return undefined;
      // Only a read failed: nothing was sent, so the outcome is known.
      if (caught instanceof ForgeError) throw new ForgeError(caught.failure, caught.message, true);
      throw caught;
    }
  }

  async queuePlace(number: number): Promise<HostQueuePlace> {
    return (await this.readQueuePlace(number)).place;
  }

  async queuePlaceBeforeSend(
    number: number,
    head: string,
    since: number,
  ): Promise<HostQueuePlace | undefined> {
    const entry = await this.readQueueEntry(number, `#${number}`);
    if (!entry || entry.way === "merge") return undefined;
    const read = await this.readQueuePlace(number, since);
    return read.head === head ? read.place : undefined;
  }

  async turnOffOwnAutoMerge(number: number): Promise<boolean> {
    const { id, place } = await this.readQueuePlace(number);
    if (place.armed !== "own") return false;
    const refused = refusalOf(
      (await this.door.graphql(DISABLE_AUTO_MERGE, { id })) as MutationAnswer,
      "disablePullRequestAutoMerge",
    );
    if (refused !== undefined)
      throw new ForgeError(
        "refused",
        `GitHub did not turn off auto-merge for #${number}${refused ? `: ${refused}` : ""}`,
      );
    return true;
  }

  private async readQueuePlace(number: number, since?: number) {
    return queuePlaceOf(
      (await this.pullGraphql(QUEUE_PLACE_QUERY, number)) as QueuePlaceAnswer,
      (messages) =>
        new ForgeError(
          "transient",
          `${this.door.place} did not say where #${number} stands with its merge queue${messages ? `: ${messages}` : ""}`,
        ),
      since,
    );
  }

  /** A GraphQL query about one pull request of this repository. */
  private pullGraphql(query: string, number: number) {
    return this.door.graphql(query, { ...this.door.repository(), number });
  }
}
