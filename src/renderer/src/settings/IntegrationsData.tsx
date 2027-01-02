import { INTEGRATIONS_WORDS } from "@shared/integrations";
import type { KeptOutsideData } from "@shared/savedOutsideData";
import { InboxDeleteRow } from "./IntegrationInbox";
import { OutsideDataRow } from "./OutsideDataRow";
import { ROW_GAP, SECTION_GAP, SectionLabel } from "./settingRows";

/** The deletes at the tab's foot: what the first mate and crew read, and the inbox's notes. */
export function IntegrationsData({
  kept,
  perService,
  onInboxDelete,
}: {
  kept: readonly KeptOutsideData[];
  perService: boolean;
  onInboxDelete: (() => Promise<void>) | undefined;
}) {
  if (kept.length === 0 && !onInboxDelete) return null;
  return (
    // A section is 32 above, and the tab's column already spaces each child by 12.
    <div data-integrations-data="" style={{ marginTop: `calc(${SECTION_GAP} - ${ROW_GAP})` }}>
      <SectionLabel>{INTEGRATIONS_WORDS.data}</SectionLabel>
      {perService ? (
        kept.map((entry) => <OutsideDataRow key={entry.label} kept={[entry]} label={entry.label} />)
      ) : (
        <OutsideDataRow kept={kept} />
      )}
      {onInboxDelete && <InboxDeleteRow onDelete={onInboxDelete} />}
    </div>
  );
}
