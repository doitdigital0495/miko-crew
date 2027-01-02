import { DISCORD_APPLICATIONS_PAGE } from "@shared/discord";
import * as m from "@shared/i18n/messages.generated";
import {
  INTEGRATION_KIND_NAMES,
  INTEGRATIONS_BROWSER_SIGN_IN_WORDS,
  type IntegrationKind,
  type IntegrationView,
  integrationRenameWords,
} from "@shared/integrations";
import { X_CONNECTED_APPS_PAGE, X_CONSOLE_PAGE } from "@shared/x";
import type { ReactNode } from "react";
import { Button } from "../design";
import { type McpLeftover, mcpLeftoverWords } from "./mcpLeftover";

/** What stands under a connection's row in words: no credits, held, renamed and Google's own client. */
export function IntegrationRowNotes({
  integration,
  client,
  returned,
}: {
  integration: IntegrationView;
  client: { detail: string } | undefined;
  /** What the check on coming back from Google's page found, for the row it checks. */
  returned: { detail?: string | undefined; cleared: string } | undefined;
}) {
  return (
    <>
      {integration.outOfCredits && (
        <p className="fm-integrations-renamed" data-integration-out-of-credits={integration.id}>
          {m.integrationsXOutOfCredits()}{" "}
          <Button
            variant="ghost"
            size="sm"
            data-integration-x-billing={integration.id}
            onClick={() => void window.mikocrew.app.openExternal(X_CONSOLE_PAGE)}
          >
            {m.integrationsXSetupOpenPage()}
          </Button>
        </p>
      )}
      {(integration.held || integration.blocked) && (
        <p className="fm-integrations-renamed" data-integration-held={integration.id}>
          {!integration.blocked
            ? m.integrationsMcpHeldDetail()
            : integration.kind === "google"
              ? m.integrationsGoogleBlockedDetail()
              : m.integrationsMcpBlockedDetail()}
        </p>
      )}
      {integration.renamed && (
        <p className="fm-integrations-renamed" data-integration-renamed={integration.id}>
          {integrationRenameWords(integration.renamed)}
        </p>
      )}
      {client && (
        <p className="fm-integrations-renamed" data-integration-client-detail={integration.id}>
          {returned?.detail ?? client.detail}
        </p>
      )}
      {integration.kind === "google" && (
        <p
          className="fm-integrations-renamed"
          role="status"
          aria-live="polite"
          data-integration-client-cleared={integration.id}
        >
          {returned?.cleared ?? ""}
        </p>
      )}
    </>
  );
}

/** What the person still has to end at a service whose row was removed here. */
export function IntegrationRemovedNotes({
  discord,
  x,
  leftover,
}: {
  discord: boolean;
  x: boolean;
  leftover: McpLeftover | null;
}) {
  return (
    <>
      {discord && (
        <p className="fm-integrations-renamed" role="status" data-integration-discord-removed="">
          {m.integrationsDiscordRemoved()}{" "}
          <Button
            variant="ghost"
            size="sm"
            data-integration-discord-portal-removed=""
            onClick={() => void window.mikocrew.app.openExternal(DISCORD_APPLICATIONS_PAGE)}
          >
            {m.integrationsDiscordOpenPortal()}
          </Button>
        </p>
      )}
      {x && (
        <p className="fm-integrations-renamed" role="status" data-integration-x-removed="">
          {m.integrationsXRemoved()}{" "}
          <Button
            variant="ghost"
            size="sm"
            data-integration-x-connected-apps=""
            onClick={() => void window.mikocrew.app.openExternal(X_CONNECTED_APPS_PAGE)}
          >
            {m.integrationsXOpenConnectedApps()}
          </Button>
        </p>
      )}
      {leftover && (
        <p
          className="fm-integrations-renamed"
          role="status"
          data-integration-mcp-leftover={leftover.after}
        >
          {mcpLeftoverWords(leftover)}
        </p>
      )}
    </>
  );
}

/** A sign-in waiting for the person's browser, with its page again and its Cancel. */
export function BrowserSignInAside({
  kind,
  kept,
  paste,
  onAgain,
  onCancel,
}: {
  kind: IntegrationKind;
  /** The person's own Google client is kept, so Google names it on its page. */
  kept: boolean;
  /** Where a return this computer could not hand over is pasted. */
  paste: ReactNode;
  onAgain: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="fm-connect-aside fm-forges-aside" data-integration-signing-in={kind}>
      <div style={{ fontSize: "var(--text-sm)", color: "var(--fg-2)" }}>
        {INTEGRATIONS_BROWSER_SIGN_IN_WORDS.waiting(INTEGRATION_KIND_NAMES[kind])}
      </div>
      {kind === "google" && kept && (
        <div
          data-integration-sign-in-hint=""
          style={{ fontSize: "var(--text-sm)", color: "var(--fg-3)" }}
        >
          {m.integrationsGoogleSignInHint()}
        </div>
      )}
      {paste}
      <div className="fm-forges-aside-actions">
        <Button variant="secondary" size="sm" onClick={onAgain}>
          {INTEGRATIONS_BROWSER_SIGN_IN_WORDS.again}
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          {INTEGRATIONS_BROWSER_SIGN_IN_WORDS.cancel}
        </Button>
      </div>
    </div>
  );
}
