import type { SignInKind } from "@shared/forgeKinds";
import type { ForgeSignInState } from "@shared/forges";
import { INTEGRATION_KIND_NAMES, INTEGRATIONS_SIGN_IN_HOST } from "@shared/integrations";
import type { GithubReadInput } from "../../forge";
import { apiDialectAt, type IntegrationWriteInput } from "../../forge/api";
import { forgeSignInKey } from "../../forge/signIns";
import type { AnswersField } from "../../yeses/outsideYeses";
import { ANSWER_CHANGED, answerChangedEvent, lookAtAnswer } from "../answerWatch";
import type { IntegrationBinding, IntegrationCaller } from "../binding";
import { forgeScope } from "../scopes";
import { type ForgeActionInput, forgeActions } from "./forgeActions";
import { changesOther, takesForm, withoutSecrets } from "./forgeActions/answers";
import { forgeActionLabel, forgeGroup } from "./forgeActions/labels";
import { forgeWatchAnswer, forgeWatchFilters, forgeWatchRead } from "./forgeWatch";

import { GITHUB_RELEASE_EVENTS, lookForReleases, RELEASE_PUBLISHED } from "./githubReleases";
import { GITHUB_RUN_EVENTS, lookForRuns, type MovedRepositories } from "./githubRuns";

/**
 * GitHub as an integration (docs/integrations.md, "GitHub"): the app's own
 * github.com sign-in, made and kept by the forge (`ForgeSignIns`,
 * `docs/forge.md`), seen through the integrations seam. Its actions are the
 * host's REST API by name (`forgeActions`), each sent as one of the gateway's
 * two calls through that sign-in, behind the integration's per-action
 * approval owner. Project delivery keeps the forge's rules.
 */

export const GITHUB_ID = "github";

/**
 * The gateway's calls through one connection's sign-in, whoever asks: the
 * host's first account's (`"account"`, or no `signIn`), or the account a
 * row holds, by its sign-in key (`@shared/forgeAccounts`).
 */
export type GithubIntegrationGateway = {
  /** A task's read or write, through the connection's sign-in whatever its project is. */
  read: (
    taskId: string,
    input: GithubReadInput,
    through: "account" | { host: string },
    /** The captain's click on its approval card sends it. */
    clicked?: boolean,
  ) => Promise<string>;
  write: (
    taskId: string,
    input: IntegrationWriteInput,
    through: "account" | { host: string },
    /** The captain's click on its approval card sends it. */
    clicked?: boolean,
  ) => Promise<string>;
  /**
   * The github_read or github_write call that makes a task's call at once, or
   * why no host could take its path, which answers it in place of an approval card
   * (`IntegrationBinding.insteadOfAsking`); without it every such call asks.
   */
  ownCall?: (
    taskId: string,
    input: GithubReadInput | IntegrationWriteInput,
    through: "account" | { host: string },
  ) => Promise<string | AnswersField | undefined>;
  /** The first mate's read: it has no task, so its calls count as the seat's own. */
  readAsSeat: (input: GithubReadInput, signIn?: string, clicked?: boolean) => Promise<string>;
  /**
   * The first mate's change, once the integration's approval let it run
   * (INF-1108): its calls count as the seat's own, under the same guards.
   */
  writeAsSeat: (
    input: IntegrationWriteInput,
    signIn?: string,
    clicked?: boolean,
  ) => Promise<string>;

  /**
   * A panel's read and change (docs/integrations.md, "Panels"): a panel is
   * no task and no seat, so its calls take no share of the calls left. Without them a
   * panel's call is refused.
   */
  readAsPanel?: (panel: string, input: GithubReadInput, signIn?: string) => Promise<string>;
  writeAsPanel?: (panel: string, input: IntegrationWriteInput, signIn?: string) => Promise<string>;

  /**
   * An Automation rule's timed look through the forge sign-in
   * (`readForLook`), at GitHub's events or a watch's read on any forge,
   * which throws when it cannot read; without it the binding tells no events.
   */
  readForLook?: (input: GithubReadInput, signIn?: string) => Promise<string>;
};

export type GithubIntegrationOptions = {
  /** The forge's sign-ins, each named by its key (`@shared/forgeAccounts`). */
  signIns: {
    stateOf: (key: string) => ForgeSignInState | undefined;
    loginOf: (key: string) => string | null;
    checkNow: (key: string) => Promise<void>;
    signOut: (key: string) => void;
    /** Whether the sign-in's file is here, without reading its token. */
    present?: (key: string) => boolean;
    /** Every sign-in on a host, by its key; absent, the host holds one under its own name. */
    accounts?: (host: string) => readonly { key: string }[];
  };
  gateway: GithubIntegrationGateway;
  now?: () => number;
};

/** The two actions that delete the project itself, which the gateway refuses to any other. */
const DELETES_PROJECT = new Set(["delete_repository", "delete_project"]);

/**
 * The connection id of the sign-in `key` on `host`: the first account keeps
 * the kind's fixed `id`, each further one adds its key's own id.
 */
export function accountConnectionId(id: string, host: string, key: string): string {
  return key === host ? id : `${id}-${key.slice(host.length + 1)}`;
}

export function githubIntegration(
  options: GithubIntegrationOptions,
  target: {
    host: string;
    id: string;
    name: string;
    label: string;
    kind: SignInKind;
    /** The one sign-in this binding serves, by its key; absent, every account on the host. */
    key?: string;
  } = {
    host: INTEGRATIONS_SIGN_IN_HOST,
    id: GITHUB_ID,
    name: INTEGRATION_KIND_NAMES.github,
    label: "GitHub",
    kind: "github",
  },
): IntegrationBinding {
  const { host, id, name, label, kind } = target;
  // A server running another product than the kind's public host (Bitbucket
  // Data Center) speaks its own REST API.
  const dialect = apiDialectAt(kind, host) ?? kind;
  const { sorter, actions: named, splits } = forgeActions(dialect);
  // Allow for this task covers one action in one repository or project; the project itself asks apart.
  const scope = forgeScope(dialect);
  // GitHub Actions is the product's name on a company's own server too.
  const said = (words: string) => words.replaceAll(/GitHub(?! Actions)/g, label);
  const actions = () =>
    named.map(({ groupId, ...action }) => ({
      ...action,
      scope,
      label: forgeActionLabel(dialect, action.name),
      group: forgeGroup(dialect, groupId),
      description: said(action.description),
    }));
  // The words an earlier build gave its two broad actions, which a saved yes is bound to.
  const earlier = splits.map((split) => ({
    ...split,
    was: {
      ...split.was,
      descriptions: split.was.descriptions.map((words) => words.replaceAll("GitHub", label)),
    },
  }));
  const { gateway } = options;
  // An Automation rule looks at GitHub's runs API, which GitLab's pipelines are not, nor Bitbucket's.
  const readForLook = dialect === "github" ? gateway.readForLook : undefined;
  // Every forge with an API can be watched through the host's own read
  // (docs/integrations.md, "A watch"); Bitbucket counts every read against
  // its hourly rate limit, so its watches look every five minutes.
  const watchRead = gateway.readForLook;
  const watch = watchRead
    ? answerChangedEvent({
        every: dialect === "bitbucket" || dialect === "bitbucket-data-center" ? 5 : 1,
        // i18n-exempt: served to the first mate in English
        reads: `path is one GET path of ${label}'s REST API, as a read action takes it; fields names the dot paths each answer keeps, comma-separated, such as number,title,state.`,
        filters: forgeWatchFilters,
        read: forgeWatchRead,
      })
    : undefined;
  const moved = new Map<string, MovedRepositories>();
  // Each account on the host is a connection of its own (docs/integrations.md,
  // "Several accounts"): the first keeps the kind's fixed id, each further
  // one that id and its key's own id.
  const keys = (): string[] =>
    target.key
      ? [target.key]
      : (options.signIns.accounts?.(host).map((account) => account.key) ?? [host]);
  const idOf = (key: string): string => (target.key ? id : accountConnectionId(id, host, key));
  const keyOf = (connection: string): string => {
    const key = keys().find((each) => idOf(each) === connection);
    if (key) return key;
    // A call by the fixed id while its account is gone reaches nothing: it never picks another.
    if (connection === id) return target.key ?? host;
    throw new Error("This account is no longer signed in.");
  };
  // The host's first account keeps the calls it made before several accounts.
  const through = (key: string): "account" | { host: string } =>
    key === host && !target.key ? "account" : { host: key };
  const signIn = (key: string): string | undefined =>
    key === host && !target.key ? undefined : key;
  const read = async (
    caller: IntegrationCaller,
    key: string,
    input: GithubReadInput,
  ): Promise<string> => {
    if (caller.kind === "task")
      return gateway.read(caller.taskId, input, through(key), caller.clicked);
    if (caller.kind === "firstmate") return gateway.readAsSeat(input, signIn(key), caller.clicked);
    if (!gateway.readAsPanel) throw new Error(`panels cannot reach ${label} here.`);
    return gateway.readAsPanel(caller.panel.key, input, signIn(key));
  };
  const write = async (
    caller: IntegrationCaller,
    key: string,
    input: IntegrationWriteInput,
  ): Promise<string> => {
    if (caller.kind === "task")
      return gateway.write(caller.taskId, input, through(key), caller.clicked);
    if (caller.kind === "firstmate") return gateway.writeAsSeat(input, signIn(key), caller.clicked);
    if (!gateway.writeAsPanel) throw new Error(`panels cannot reach ${label} here.`);
    return gateway.writeAsPanel(caller.panel.key, input, signIn(key));
  };
  return {
    kind: "github",
    identity: { id, name, several: true },
    connections: () =>
      keys().flatMap((key) => {
        const health = options.signIns.stateOf(key);
        if (health === undefined) return [];
        return [
          {
            id: idOf(key),
            forgeSignIn: forgeSignInKey(key),
            account: options.signIns.loginOf(key),
            health,
            actions: actions(),
            splits: earlier,
            ...(readForLook || watch
              ? {
                  events: [
                    ...(readForLook ? [...GITHUB_RUN_EVENTS, ...GITHUB_RELEASE_EVENTS] : []),
                    ...(watch ? [watch] : []),
                  ],
                }
              : {}),
          },
        ];
      }),
    ...(watchRead
      ? {
          look: async (
            connection: string,
            event: string,
            cursor: string | null,
            filter?: Record<string, string>,
          ) => {
            const now = (options.now ?? Date.now)();
            const key = keyOf(connection);
            if (event === ANSWER_CHANGED) {
              const read = forgeWatchRead(filter);
              if (typeof read === "string") throw new Error(read);
              const answer = forgeWatchAnswer(
                await watchRead({ path: read.input.path, ...read.fields }, signIn(key)),
                label,
                now,
              );
              return { ...lookAtAnswer(answer.text, cursor, filter), reading: answer.reading };
            }
            if (!readForLook) throw new Error(`${label} tells no event "${event}".`);
            const read = (input: GithubReadInput) => readForLook(input, signIn(key));
            const seen = moved.get(key) ?? new Map();
            moved.set(key, seen);
            return event === RELEASE_PUBLISHED
              ? lookForReleases(read, cursor, filter, now, seen)
              : lookForRuns(read, event, cursor, filter, now, seen);
          },
        }
      : {}),
    ...(options.signIns.present
      ? { saved: () => keys().some((key) => options.signIns.present?.(key) ?? false) }
      : {}),
    check: (connection) => options.signIns.checkNow(keyOf(connection)),
    remove: (connection) => options.signIns.signOut(keyOf(connection)),
    hearsClicks: true,
    insteadOfAsking: async (connection, _action, input, taskId) => {
      const call = input as ForgeActionInput;
      // github_write sends neither a form nor this call's file, so those ask as their rule says.
      if (call.file !== undefined || takesForm(dialect, call)) return undefined;
      return gateway.ownCall?.(
        taskId,
        call as GithubReadInput | IntegrationWriteInput,
        through(keyOf(connection)),
      );
    },
    call: async (connection, action, input, caller) => {
      const key = keyOf(connection);
      const call = input as ForgeActionInput;
      const { method, path, fields } = call;
      if (method === "GET" || method === "HEAD")
        return {
          text: withoutSecrets(
            action,
            await read(caller, key, { method, path, ...(fields ? { fields } : {}) }),
          ),
        };
      const other = await changesOther(action, sorter.sort(call), call, (at) =>
        read(caller, key, { path: at }),
      );
      if (other !== undefined) throw new Error(other);
      return {
        text: withoutSecrets(
          action,
          await write(caller, key, {
            ...call,
            method,
            ...(takesForm(dialect, call) ? { form: true } : {}),
            ...(DELETES_PROJECT.has(action) ? { deletesProject: true } : {}),
          }),
        ),
      };
    },
  };
}
