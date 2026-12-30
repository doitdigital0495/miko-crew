import { formatList } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import type { SecretAction, SecretsView } from "@shared/secrets";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../design";
import { SecretQuestion } from "./SecretQuestion";

/**
 * The vaults the crew's search may name (docs/secrets.md, "The crew's vault
 * search"), saved through Secrets under its own confirmation. Until a choice
 * is saved every vault is ticked and none is shared. Without a choice to make,
 * it names the vaults instead.
 */
export function OnePasswordCrewVaults({ named }: { named: readonly { name: string }[] }) {
  const [view, setView] = useState<SecretsView | null>(null);
  const [draft, setDraft] = useState<string[] | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const question =
    view?.question?.about.kind === "rule" && view.question.about.rule === "crew-vaults"
      ? view.question
      : null;
  const open = useRef(question);
  open.current = question;

  const refresh = useCallback(async () => {
    // A read that failed leaves the plain list of vaults; the next change reads again.
    setView(await window.mikocrew.secrets.view().catch(() => null));
  }, []);
  useEffect(() => {
    void refresh();
    const off = window.mikocrew.secrets.onChange(() => void refresh());
    return () => {
      off();
      // Leaving drops an open question: its Keep pass changes nothing.
      if (open.current)
        void window.mikocrew.secrets
          .action({ kind: "answer", pass: open.current.keep.pass })
          .catch(() => undefined);
    };
  }, [refresh]);

  const choice = view?.crewVaults;
  if (!choice)
    return (
      <p style={{ margin: 0 }} data-onepassword-vaults="">
        {named.length > 0
          ? m.integrationsOnePasswordVaults({ vaults: formatList(named.map((v) => v.name)) })
          : m.integrationsOnePasswordNoVaults()}
      </p>
    );
  const saved = choice.chosen;
  const ticked = draft ?? saved ?? choice.vaults.map((vault) => vault.id);
  const unchanged =
    saved !== undefined &&
    choice.vaults.every((vault) => saved.includes(vault.id) === ticked.includes(vault.id));
  const act = async (input: SecretAction) => {
    setBusy(true);
    setSaid(null);
    try {
      const next = await window.mikocrew.secrets.action(input);
      setView(next);
      setSaid(next.message);
      setDraft(null);
    } catch {
      setSaid(m.secretsVaultsUnchanged());
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-onepassword-crew-vaults="" style={{ display: "grid", gap: "var(--space-2)" }}>
      <fieldset
        disabled={choice.readOnly !== undefined || busy}
        style={{ border: 0, margin: 0, padding: 0, display: "grid", gap: "var(--space-1)" }}
      >
        <legend style={{ padding: 0, marginBlockEnd: "var(--space-1)", color: "var(--fg-1)" }}>
          {m.integrationsOnePasswordCrewVaults()}
        </legend>
        {choice.vaults.map((vault) => (
          <label
            key={vault.id}
            style={{ display: "flex", gap: "var(--space-2)", alignItems: "center" }}
          >
            <input
              type="checkbox"
              data-onepassword-crew-vault={vault.id}
              checked={ticked.includes(vault.id)}
              onChange={(event) =>
                setDraft(
                  event.target.checked
                    ? [...ticked, vault.id]
                    : ticked.filter((id) => id !== vault.id),
                )
              }
            />
            {vault.name}
          </label>
        ))}
      </fieldset>
      <p style={{ margin: 0 }}>{m.integrationsOnePasswordCrewVaultsNote()}</p>
      {choice.readOnly !== undefined ? (
        <p style={{ margin: 0 }}>{choice.readOnly}</p>
      ) : (
        <div style={{ display: "flex", gap: "var(--space-2)", alignItems: "center" }}>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            data-onepassword-crew-vaults-save=""
            pending={busy}
            off={unchanged}
            onClick={() =>
              void act({
                kind: "crew-vaults",
                vaults: ticked.filter((id) => choice.vaults.some((vault) => vault.id === id)),
              })
            }
          >
            {m.integrationsOnePasswordCrewVaultsSave()}
          </Button>
          {saved === undefined && <span>{m.integrationsOnePasswordCrewVaultsUnsaved()}</span>}
        </div>
      )}
      {said && (
        <p role="status" style={{ margin: 0, color: "var(--fg-1)" }}>
          {said}
        </p>
      )}
      {question && (
        <SecretQuestion
          question={question}
          answering={busy}
          onAnswer={(pass) => void act({ kind: "answer", pass })}
        />
      )}
    </div>
  );
}
