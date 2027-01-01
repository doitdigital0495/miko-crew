import type {
  BankAppPrepareResponse,
  BankAppSaveInput,
  BankAspspsResponse,
  BankLinkCancelInput,
  BankLinkFinishInput,
  BankLinkStartInput,
  BankLinkStartResponse,
} from "./bank";
import type { ClickUpConnectInput } from "./clickup";
import type { IntegrationCloudRequest } from "./cloudSandboxes";
import type { EboekhoudenConnectInput } from "./eboekhouden";
import type {
  IntegrationAddHow,
  IntegrationConfigure,
  IntegrationDiscordRequest,
  IntegrationEffect,
  IntegrationKind,
  IntegrationMcpAdd,
  IntegrationPlacesView,
  IntegrationRulesChoice,
  IntegrationSignInConsent,
  IntegrationSignInTarget,
  IntegrationsView,
  OnePasswordConnectInput,
  OnePasswordDesktopSupportView,
  OnePasswordItemFieldsView,
  OnePasswordItemSummaryView,
  OnePasswordResolvedTargetView,
  OnePasswordVaultView,
} from "./integrations";

/** `window.mikocrew.integrations` (`FirstmateApi`, ./windowApi.ts). */
export type IntegrationsApi = {
  list: () => Promise<IntegrationsView>;
  /**
   * Add an MCP server. With `signIn`, a server at an address that asks for
   * a sign-in opens its page in the person's browser (`IntegrationsView.signingIn`)
   * and answers once the browser comes back; without it, such a server is refused.
   */
  addMcp: (
    server: IntegrationMcpAdd,
    how?: IntegrationAddHow,
  ) => Promise<{ id: string; view: IntegrationsView }>;
  /** Sign an MCP server's row in again in the person's browser; Always allow on its actions ends. */
  signInAgain: (id: string) => Promise<IntegrationsView>;
  /** Open the waiting sign-in's page once more; with `attempt`, only that attempt's page. */
  openSignInPage: (only?: { attempt: string }) => Promise<IntegrationsView>;
  /**
   * Sign in to a kind that signs in in the person's browser (Google): it
   * opens the page there and answers once the browser comes back. A kind
   * with a notice (`INTEGRATION_NOTICES`) needs the person's accept of it.
   */
  /**
   * Sign in in the person's browser; `target` names which account of a kind
   * that takes several (Google's) and rides only beside `consent`.
   */
  signIn: (
    kind: IntegrationKind,
    consent?: IntegrationSignInConsent,
    target?: IntegrationSignInTarget,
  ) => Promise<{ id: string; view: IntegrationsView }>;
  /** Add a sign-in held as another account as a row of its own, or let it go (`IntegrationsView.otherAccount`). */
  answerOtherAccount: (
    kind: IntegrationKind,
    add: boolean,
  ) => Promise<{ id?: string; view: IntegrationsView }>;
  /** End the sign-in waiting for the browser; with `attempt`, only that attempt. */
  cancelSignIn: (only?: { attempt: string }) => Promise<IntegrationsView>;
  /**
   * On a computer that controls a first mate: the address the browser ended
   * on, pasted, for the sign-in there whose return this computer could not
   * catch (docs/view.md, "A sign-in that returns to the first mate's
   * computer"), with what that sign-in answered.
   */
  signInReturn: (id: string, address: string) => Promise<{ status: number; page: string }>;
  /** Link the inbox's command into /usr/local/bin, where that is free and writable. */
  linkInbox: () => Promise<IntegrationsView>;
  configure: (id: string, patch: IntegrationConfigure) => Promise<IntegrationsView>;
  rule: (
    id: string,
    action: string,
    allowed: boolean,
    expected?: string,
  ) => Promise<IntegrationsView>;
  /** One rule for a group's actions at once; a refused choice changes none of them. */
  rules: (id: string, choice: IntegrationRulesChoice) => Promise<IntegrationsView>;
  /** One press on a connection's group line: every action of the effect, in one write. */
  groupRule: (
    id: string,
    effect: IntegrationEffect,
    allowed: boolean,
    expected?: string,
  ) => Promise<IntegrationsView>;
  /** Always allow here's saved places and open tasks' yeses (INF-7339 piece 2). */
  places: () => Promise<IntegrationPlacesView>;
  /** The captain's Remove on one saved place; the next call there asks. */
  forgetPlace: (id: string, action: string, scope: string) => Promise<IntegrationPlacesView>;
  remove: (id: string) => Promise<IntegrationsView>;
  check: (id: string) => Promise<IntegrationsView>;
  /** Keep the captain's key for one slot, or forget it with null; nothing hands it back. */
  secret: (id: string, slot: string, value: string | null) => Promise<IntegrationsView>;
  /** A Discord bot from its token, a new token for its row, or which team member is the person; nothing hands the token back. */
  discord: (request: IntegrationDiscordRequest) => Promise<{ id?: string; view: IntegrationsView }>;
  /** An account at a cloud sandbox provider: its key, its limits, its place in the order, and the yes to a project's code going there; nothing hands the key back. */
  cloud: (request: IntegrationCloudRequest) => Promise<{ id?: string; view: IntegrationsView }>;
  /** Keep the person's own client from the file they dropped or pasted (Google's). */
  keepClient: (
    kind: IntegrationKind,
    file: string,
    target?: IntegrationSignInTarget,
  ) => Promise<IntegrationsView>;
  /** Forget the client kept for the next account, which has not signed in yet. */
  forgetClient: (kind: IntegrationKind) => Promise<IntegrationsView>;
  /** e-Boekhouden's API token, kept as a hidden Secrets entry (docs/integrations.md, "e-Boekhouden"). */
  eboekhouden: {
    connect: (input: EboekhoudenConnectInput) => Promise<IntegrationsView>;
  };
  /** Read-only Bank accounts over Enable Banking (docs/integrations.md, "Banks"). */
  bank: {
    prepare: () => Promise<BankAppPrepareResponse>;
    saveApp: (input: BankAppSaveInput) => Promise<IntegrationsView>;
    aspsps: (country?: string) => Promise<BankAspspsResponse>;
    linkStart: (input: BankLinkStartInput) => Promise<BankLinkStartResponse>;
    linkFinish: (input: BankLinkFinishInput) => Promise<{ id: string; view: IntegrationsView }>;
    linkCancel: (input?: BankLinkCancelInput) => Promise<IntegrationsView>;
  };
  clickup: {
    connect: (input: ClickUpConnectInput) => Promise<IntegrationsView>;
  };
  onepassword: {
    connect: (input: OnePasswordConnectInput) => Promise<IntegrationsView>;
    desktop: () => Promise<OnePasswordDesktopSupportView>;
    vaults: () => Promise<OnePasswordVaultView[]>;
    items: (vaultId: string) => Promise<OnePasswordItemSummaryView[]>;
    fields: (vaultId: string, itemId: string) => Promise<OnePasswordItemFieldsView>;
    resolve: (reference: string) => Promise<OnePasswordResolvedTargetView>;
  };
  onChange: (listener: (view: IntegrationsView) => void) => () => void;
};
