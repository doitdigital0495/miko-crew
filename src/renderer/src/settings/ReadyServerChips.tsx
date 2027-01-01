import * as m from "@shared/i18n/messages.generated";
import type { IntegrationMcpAdd, IntegrationView } from "@shared/integrations";
import { MOLLIE_MCP_ADDRESS, MOLLIE_NAME, showsMollieChip } from "@shared/mollie";
import { RENTMAN_MCP_ADDRESS, RENTMAN_NAME, showsRentmanChip } from "@shared/rentman";
import type { ThisMac } from "@shared/thisMac";
import { plusIcon } from "./ForgeSection";

const READY_SERVERS = [
  { name: MOLLIE_NAME, runs: MOLLIE_MCP_ADDRESS, shown: showsMollieChip },
  { name: RENTMAN_NAME, runs: RENTMAN_MCP_ADDRESS, shown: showsRentmanChip },
] as const;

/** One chip for each built-in server the person can connect at once (docs/integrations.md, "Mollie", "Rentman"). */
export function ReadyServerChips({
  thisMac,
  integrations,
  onPick,
}: {
  thisMac: ThisMac | null;
  integrations: readonly IntegrationView[];
  onPick: (server: IntegrationMcpAdd) => void;
}) {
  return READY_SERVERS.filter((server) => server.shown(thisMac, integrations)).map(
    ({ name, runs }) => (
      <button
        key={name}
        type="button"
        className="fm-connect-chip"
        data-integration-mcp-pick={name}
        aria-label={m.integrationsMcpAdd({ name })}
        onClick={() => onPick({ name, runs })}
      >
        {plusIcon}
        <span>{name}</span>
      </button>
    ),
  );
}
