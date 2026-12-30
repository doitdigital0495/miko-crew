import { formatNumber } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import type { IntegrationsView, IntegrationView } from "@shared/integrations";
import { Button } from "../design";
import { OnePasswordCrewVaults } from "./OnePasswordCrewVaults";
import { OnePasswordSetup } from "./OnePasswordSetup";

/** What a 1Password row says under itself: what it reaches, its new token's form, and Disconnect. */
export function OnePasswordRowDetail({
  onepassword,
  replacing,
  onReplacing,
  onDisconnect,
  onView,
}: {
  onepassword: NonNullable<IntegrationView["onepassword"]>;
  replacing: boolean;
  onReplacing: (replacing: boolean) => void;
  onDisconnect: () => void;
  onView: (view: IntegrationsView) => void;
}) {
  return (
    <div
      data-onepassword-details=""
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "var(--space-2)",
        padding: "var(--space-2) var(--space-3)",
        fontSize: "var(--text-xs)",
        color: "var(--fg-2)",
      }}
    >
      {onepassword.mode === "desktop" ? (
        <>
          <p style={{ margin: 0 }} data-onepassword-account-linked="">
            {m.integrationsOnePasswordAccountLinked({
              account: onepassword.account ?? "",
            })}
          </p>
          <p style={{ margin: 0, color: "var(--fg-2)" }} data-onepassword-account-advice="">
            {m.integrationsOnePasswordAccountAdvice()}
          </p>
        </>
      ) : (
        <>
          <OnePasswordCrewVaults named={onepassword.vaults} />
          <p style={{ margin: 0, color: "var(--fg-2)" }} data-onepassword-readonly-advice="">
            {m.integrationsOnePasswordReadOnlyAdvice()}
          </p>
          {onepassword.multiVault && (
            <p
              style={{ margin: 0, color: "var(--warn)" }}
              role="status"
              data-onepassword-warn-multi=""
            >
              {m.integrationsOnePasswordWarnMultiVault({
                count: formatNumber(onepassword.vaults.length),
              })}
            </p>
          )}
        </>
      )}
      <p style={{ margin: 0, color: "var(--fg-3)" }} data-onepassword-no-actions="">
        {m.integrationsOnePasswordNoActions()}
      </p>
      <div style={{ display: "flex", gap: "var(--space-2)" }}>
        {onepassword.mode !== "desktop" && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            data-onepassword-replace=""
            onClick={() => onReplacing(true)}
          >
            {m.integrationsOnePasswordReplace()}
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-onepassword-disconnect=""
          onClick={onDisconnect}
        >
          {m.integrationsOnePasswordDisconnect()}
        </Button>
      </div>
      {replacing && (
        <OnePasswordSetup
          replace
          onConnected={(next) => {
            onView(next);
            onReplacing(false);
          }}
          onCancel={() => onReplacing(false)}
        />
      )}
    </div>
  );
}
