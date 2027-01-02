import * as m from "@shared/i18n/messages.generated";
import type { RefObject } from "react";
import { plusIcon } from "./ForgeSection";

/** A service whose own setup takes the MCP form's place; `chip` takes the focus back on Cancel. */
export function IntegrationSetupChip({
  chip,
  kind,
  name,
  label = name,
  open,
  onOpen,
}: {
  chip: RefObject<HTMLButtonElement | null>;
  kind: "slack" | "outlook" | "x" | "discord";
  name: string;
  label?: string;
  open: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      ref={chip}
      type="button"
      className="fm-connect-chip"
      {...{ [`data-integration-${kind}`]: "" }}
      aria-label={m.integrationsMcpAdd({ name })}
      aria-expanded={open}
      onClick={onOpen}
    >
      {plusIcon}
      <span>{label}</span>
    </button>
  );
}
