import { BRAND_DETACHED } from "@shared/brand";
import { COMMUNITY, communityHasAll } from "@shared/community";
import * as m from "@shared/i18n/messages.generated";
import { STAR_PAGE_URL } from "@shared/releaseTracking";
import { useEffect, useState } from "react";
import { Button } from "../design";
import { ROW_GAP, SectionLabel, SettingRow } from "./settingRows";

/** The last answer this window read, so opening the tab again never shows the ask to someone who starred. */
let lastStarred = false;

/**
 * Settings → Community (docs/release-notes.md "The star ask"): the project
 * on GitHub, with its star ask, and its Discord and account on X where it has
 * them (`COMMUNITY`). Each button opens a page in the browser; the person
 * stars the project there themselves, since GitHub forbids automated
 * starring. A detached build (`BRAND_DETACHED`) never reads the answer, so
 * it asks for no star and only offers the page.
 */
export function CommunityTab() {
  const [starred, setStarred] = useState(lastStarred);
  useEffect(() => {
    let live = true;
    void window.mikocrew.star
      .get()
      .then((star) => {
        lastStarred = star.starred;
        if (live) setStarred(star.starred);
      })
      // A first mate's computer too old to answer, or out of reach, leaves the ask.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  return (
    <div data-community>
      {communityHasAll() && <SectionLabel>{m.settingsCommunityGroup()}</SectionLabel>}
      <div style={{ display: "flex", flexDirection: "column", gap: ROW_GAP }}>
        <SettingRow
          id="community-github"
          title={m.settingsCommunityGitHub()}
          description={
            BRAND_DETACHED
              ? null
              : starred
                ? m.settingsCommunityGitHubStarred()
                : m.settingsCommunityGitHubAsk()
          }
          control={<OpenPage url={STAR_PAGE_URL} name={m.settingsCommunityGitHubOpen()} />}
        />
        {COMMUNITY.discord && (
          <SettingRow
            id="community-discord"
            title={m.settingsCommunityDiscord()}
            description={m.settingsCommunityDiscordLine()}
            control={<OpenPage url={COMMUNITY.discord} name={m.settingsCommunityDiscordOpen()} />}
          />
        )}
        {COMMUNITY.x && (
          <SettingRow
            id="community-x"
            title={m.settingsCommunityX()}
            description={m.settingsCommunityXLine()}
            control={<OpenPage url={COMMUNITY.x} name={m.settingsCommunityXOpen()} />}
          />
        )}
      </div>
    </div>
  );
}

/** Every button reads Open; `name` tells a screen reader which page it opens. */
function OpenPage({ url, name }: { url: string; name: string }) {
  return (
    <Button
      size="sm"
      variant="secondary"
      aria-label={name}
      onClick={() => void window.mikocrew.app.openExternal(url).catch(() => {})}
    >
      {m.settingsCommunityOpen()}
    </Button>
  );
}
