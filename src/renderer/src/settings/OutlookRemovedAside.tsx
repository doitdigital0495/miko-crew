import * as m from "@shared/i18n/messages.generated";
import { Button } from "../design";

/** After an Outlook row is removed: where the person takes back Microsoft's consent. */
export function OutlookRemovedAside({
  name,
  revokeUrl,
  onClose,
}: {
  name: string;
  revokeUrl: string;
  onClose: () => void;
}) {
  return (
    <div
      className="fm-connect-aside fm-forges-aside"
      role="status"
      aria-live="polite"
      data-integration-outlook-removed=""
    >
      <div className="fm-integrations-notice">
        <p className="fm-integrations-notice-lead">
          {m.integrationsOutlookRemovedNotice({ name: name })}
        </p>
        <div className="fm-forges-aside-actions">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void window.mikocrew.app.openExternal(revokeUrl)}
          >
            {m.integrationsOutlookRevokeOpen()}
          </Button>
          <Button variant="ghost" size="sm" onClick={onClose}>
            {m.settingsAddProjectClose()}
          </Button>
        </div>
      </div>
    </div>
  );
}
