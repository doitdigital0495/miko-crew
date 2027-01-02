import { HOME } from "@shared/deviceNames";
import { workRequests } from "@shared/work";
import type { TaskIntegrations } from "../integrations";
import type { IntegrationAnswer } from "../integrations/binding";

const integrationAnswerSchema = workRequests["miko:work:use-integration"].response;
type IntegrationWireAnswer = ReturnType<typeof integrationAnswerSchema.parse>;

/** Why a change of a waiting call never went to an older home. */
export const CALL_REPLACES_REFUSAL =
  // i18n-exempt: served to the crewmate as a tool answer
  "Refused: the home app is too old to change a waiting call, so nothing was kept or run. Update Miko Crew on the home computer, or leave the call as it is.";

/** What a computer that runs work asks its home for the integrations command, by work request. */
export type AskHomeForIntegrations = (
  channel:
    | "miko:work:integrations"
    | "miko:work:use-integration"
    | "miko:work:ask-integrations-ahead",
  input: object,
  signal?: AbortSignal,
) => Promise<unknown>;

/**
 * What an older home answered, every action whole, as this computer asked
 * for it: the actions without what they do and take, or the one it named.
 */
function narrowed(
  shown: Record<string, unknown>,
  action: string | undefined,
): Record<string, unknown> | IntegrationAnswer {
  const { actions, ...rest } = shown;
  if (!Array.isArray(actions)) return shown;
  if (action === undefined)
    return {
      ...rest,
      actions: actions.map(({ description: _does, input: _input, ...named }) => named),
    };
  const one = actions.find((entry) => entry.name === action);
  return one
    ? { integration: rest.integration, connection: rest.connection, action: one }
    : {
        // i18n-exempt: words served to the crew, which stay English
        text: `${rest.integration} has no action "${action}". Show it without an action for its names.`,
        refused: "invalid",
      };
}

/**
 * The integrations a task's command reaches on a computer that runs work
 * (docs/integrations.md, "On a computer that runs work"): each list and show
 * is asked of the home (`miko:work:integrations`), and each call too
 * (`miko:work:use-integration`). The home answers it with its own integrations
 * and sign-ins under the task's rules, and keeps the answer, so one asked
 * again after a drop is answered once. Nothing of a sign-in is here. The
 * command's `signal` ends a wait it could no longer answer: one never sent
 * then is not sent when the home returns.
 */
export function integrationsAskedOfHome(
  ask: AskHomeForIntegrations,
  homeAsksAhead: () => boolean = () => false,
  homeReplaces: () => boolean = () => false,
): TaskIntegrations {
  const asked = async (
    channel:
      | "miko:work:integrations"
      | "miko:work:use-integration"
      | "miko:work:ask-integrations-ahead",
    input: object,
    signal?: AbortSignal,
  ): Promise<IntegrationWireAnswer> =>
    integrationAnswerSchema.parse(await ask(channel, input, signal));
  const words = (answer: IntegrationWireAnswer) => ({
    text: answer.text ?? `${HOME.The} answered nothing.`,
    ...(answer.refused ? { refused: answer.refused } : {}),
  });
  return {
    list: async (signal) => {
      const answer = await asked("miko:work:integrations", {}, signal);
      const rows = answer.data?.integrations;
      if (!Array.isArray(rows)) throw new Error(words(answer).text);
      return rows as Record<string, unknown>[];
    },
    show: async (name, signal, action) => {
      const answer = await asked(
        "miko:work:integrations",
        { name, short: true, ...(action === undefined ? {} : { action }) },
        signal,
      );
      return answer.data ? narrowed(answer.data, action) : words(answer);
    },
    // A change of a waiting call is asked only of a home that reads `replaces`
    // (`integration-call-replaces.md`): an older one would keep both versions.
    call: async (name, action, input, signal, reason, replaces) => {
      if (replaces !== undefined && !homeReplaces())
        return { text: CALL_REPLACES_REFUSAL, refused: "refused" };
      return words(
        await asked(
          "miko:work:use-integration",
          {
            name,
            action,
            input,
            ...(reason !== undefined ? { reason } : {}),
            ...(replaces !== undefined ? { replaces } : {}),
          },
          signal,
        ),
      );
    },
    // Asked only of a home that keeps rows asked ahead (`integrations-ask-ahead.md`).
    ahead: async (rows, signal) => {
      if (!homeAsksAhead())
        return {
          text: `Refused: ${HOME.the} runs an older Miko Crew that cannot ask ahead. Call each action when it is needed; nothing was kept.`,
          refused: "refused",
        };
      const answer = await asked("miko:work:ask-integrations-ahead", { rows }, signal);
      return { ...words(answer), ...(answer.data ? { data: answer.data } : {}) };
    },
  };
}
