import type { AutomationList, AutomationRule } from "@shared/automation";
import { DISCORD_APPLICATIONS_PAGE, DISCORD_NAME } from "@shared/discord";
import { hostOfSignInKey } from "@shared/forgeAccounts";
import { isServerIntegration } from "@shared/forgeKinds";
import type { ForgeSignInView, ForgesView } from "@shared/forges";
import { formatList } from "@shared/i18n/format";
import * as m from "@shared/i18n/messages.generated";
import {
  INTEGRATION_KIND_NAMES,
  INTEGRATION_NOTICES,
  INTEGRATIONS_BROWSER_SIGN_IN_WORDS,
  INTEGRATIONS_MCP_WORDS,
  INTEGRATIONS_SIGN_IN_HOST,
  INTEGRATIONS_WORDS,
  type IntegrationKind,
  type IntegrationMcpAdd,
  type IntegrationPlacesView,
  type IntegrationRule,
  type IntegrationSettingsPatch,
  type IntegrationSignInConsent,
  type IntegrationsView,
  type IntegrationView,
  integrationGroupsSettable,
  integrationRenameWords,
  MCP_SIGN_IN_PICKS,
  NOTICE_ACCEPTED,
} from "@shared/integrations";
import { MOLLIE_MCP_ADDRESS, MOLLIE_NAME, showsMollieChip } from "@shared/mollie";
import { OUTLOOK_NAME, outlookRevokePage, parseOutlookRuns } from "@shared/outlook";
import { RENTMAN_MCP_ADDRESS, RENTMAN_NAME, showsRentmanChip } from "@shared/rentman";
import type { RepoView } from "@shared/repos";
import type { KeptOutsideData } from "@shared/savedOutsideData";
import { SLACK_NAME } from "@shared/slack";
import type { ThisMac } from "@shared/thisMac";
import { isXAddress, X_CONNECTED_APPS_PAGE, X_CONSOLE_PAGE, X_NAME } from "@shared/x";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ChipLead } from "../accounts/BrandMark";
import { choicesForUseOn, UseOnPanel, useUseOnProjects } from "../accounts/UseOnPanel";
import { useShellStore } from "../app/store";
import { Button, Input } from "../design";
import { focusWithRing } from "../design/focus";
import { useFirstMateName } from "../devices/useFirstMatePlace";
import { googleUpdateThereWords, isView } from "../devices/viewWords";
import { AccountRemoval, projectsUsing } from "./AccountRemoval";
import { CommitsAs } from "./CommitsAs";
import { ComputerGroup } from "./ComputerGroup";
import { landOnForge } from "./forgeLanding";
import { IntegrationActions, pressKey } from "./IntegrationActions";
import { InboxDeleteRow, InboxSection } from "./IntegrationInbox";
import { IntegrationKeys } from "./IntegrationKeys";
import { IntegrationRow, type IntegrationRowPlace } from "./IntegrationRow";
import { IntegrationNoticeAside, ReturnPaste } from "./IntegrationSignInAsides";
import { splitIntegrations } from "./integrationSplit";
import "./integrations.css";
import { appReadExecutor } from "../plugins/reads/appExecutor";
import { BankSetup } from "./BankSetup";
import { ClickUpChip, ClickUpSetup, useClickUpSetup } from "./ClickUpSetup";
import { DeviceForgeRows } from "./DeviceForgeRows";
import { DiscordRowDetail, DiscordSetup } from "./DiscordSetup";
import { EboekhoudenChip, EboekhoudenForm } from "./EboekhoudenSetup";
import { ForgeSignInStep, HostChip, plusIcon, useForgeHostSignIn } from "./ForgeSection";
import { GoogleClientSetup, googleClientState, useGoogleReturnCheck } from "./GoogleClientSetup";
import {
  GOOGLE_ADD,
  type GoogleAt,
  GoogleOtherAccount,
  GoogleRemoveConfirm,
  needsSetup,
  useGoogleAim,
} from "./GoogleRowAsides";
import { IntegrationRename } from "./IntegrationRename";
import { McpAddForm, type McpFormWait, McpSignInWait, takeMcpFormAttempt } from "./McpAddForm";
import { OnePasswordSetup } from "./OnePasswordSetup";
import { OutlookAreasEditor } from "./OutlookAreasEditor";
import { OutlookSetup } from "./OutlookSetup";
import { OutsideDataRow } from "./OutsideDataRow";
import { PrivateSitesSection } from "./PrivateSitesSection";
import { SlackSetup } from "./SlackSetup";
import { LABEL_GAP, ROW_GAP, SECTION_GAP, SectionLabel, SettingError } from "./settingRows";
import { useEboekhoudenForm } from "./useEboekhoudenForm";
import { XSetup } from "./XSetup";
import "../accounts/connectChips.css";
import "./forges.css";

/**
 * Settings -> Integrations (docs/integrations.md; design skill
 * `components/integrations/IntegrationRow`): what the first mate and the
 * crew reach outside the person's projects, one row per connection signed
 * in as the person. A row's chevron opens its actions, each with what it
 * does and its rule, and a switch that turns it off; its menu checks the
 * sign-in now, pauses it, or signs out and removes it. The chips at the
 * foot connect a kind not yet connected, and add an MCP server: its form
 * takes a name and what the server runs, connects, and opens the new row
 * on the tools the server listed (INF-781, the captain's q7: trust the
 * server's list and show it after).
 *
 * GitHub is the first kind, and its sign-in is the forge's device flow
 * (`docs/forge.md`): this tab starts it, shows the code, and follows the
 * `miko:forges` push for how it ends, as Settings -> Projects did before the
 * sign-in moved here (INF-775, the captain's q2). Under the connections, each
 * other computer that runs work has its own GitHub row, for its own clones
 * and pushes, with its Sign in, its code and its Sign out
 * (`DeviceForgeRows.tsx`); Settings -> Projects holds no sign-in. Google signs in in the
 * person's browser (`integrations.signIn`), after its notice: what
 * Miko Crew uses from Google and where it goes, which the
 * person accepts before anything is asked of Google (INF-949). While the
 * app waits for the browser to come back, an aside says so, opens the page
 * again or cancels, and the new row opens once it is back. The Miko Crew
 * Inbox, Miko Crew's own integration, has its own box under the
 * connections (the captain's reply on INF-1214, moved by INF-1474): what
 * it is and a switch, off until the person turns it on
 * (docs/integrations.md, "The inbox"); on, it shows the line a program
 * runs to send a note, a link for the short name, and whether a rule tells
 * the first mate, which turning the inbox on first adds and turns on (the
 * captain's word on INF-1214). The switch is the inbox's pause, and its
 * delete is in the Data section (INF-1567, the captain's direction C). The
 * Data section at the foot holds the deletes of what the first mate and
 * crew read, Delete Google content whether or not Google is
 * connected, and the inbox's notes while it is kept (the captain:
 * "maybe all data deletion stuff gets put into another "Data" section at
 * the bottom of the integrations tab"). Every change here goes through the
 * same channels the first mate's `app_change` lines reach.
 */

const EMPTY: IntegrationsView = { integrations: [], addable: [] };
const NO_FORGES: ForgesView = { signIns: [], hosts: [], flow: null, ended: null };

const NO_PLACES: IntegrationPlacesView = { places: [], tasks: [] };
const NO_PRESSES: ReadonlyMap<string, IntegrationRule> = new Map();

export function IntegrationsTab(
  props: { initialView?: IntegrationsView; thisMac?: ThisMac | null } = {},
) {
  const storeThisMac = useShellStore((s) => s.thisMac);
  const thisMac = "thisMac" in props ? (props.thisMac ?? null) : storeThisMac;
  const [view, setView] = useState<IntegrationsView>(props.initialView ?? EMPTY);
  const [forges, setForges] = useState<ForgesView>(NO_FORGES);
  const [loaded, setLoaded] = useState(props.initialView !== undefined);
  const [open, setOpen] = useState<string | null>(null);
  /**
   * The row whose Use on picker is open (docs/integrations.md, "Use on"),
   * and the row just added, whose picker opens once if its service already
   * had a connection.
   */
  const [useOnOpen, setUseOnOpen] = useState<string | null>(null);
  const [askUseOn, setAskUseOn] = useState<string | null>(null);
  const useOnProjects = useUseOnProjects();
  const [editing, setEditing] = useState<{ id: string; trigger: HTMLButtonElement } | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; trigger: HTMLButtonElement } | null>(null);
  const [starting, setStarting] = useState(false);
  const [adding, setAdding] = useState(false);
  const addChip = useRef<HTMLButtonElement>(null);
  const slackChip = useRef<HTMLButtonElement>(null);
  const outlookChip = useRef<HTMLButtonElement>(null);
  const xChip = useRef<HTMLButtonElement>(null);
  const discordChip = useRef<HTMLButtonElement>(null);
  /** What the MCP form opens with - a pick, or a card's server - and whether it connects at once. */
  const [mcpPreset, setMcpPreset] = useState<{ server: IntegrationMcpAdd; go: boolean } | null>(
    null,
  );
  const mcpForm = useRef(0);
  /** Slack's setup takes the MCP form's place, with the name a card asked for (docs/integrations.md, "Slack"). */
  const [slackSetup, setSlackSetup] = useState<{ name?: string } | null>(null);
  /** Outlook's guided setup takes the MCP form's place (docs/integrations.md, "Outlook"). */
  const [outlookSetup, setOutlookSetup] = useState<{ name?: string } | null>(null);
  /** Post-remove guidance for revoking Microsoft consent after removing an Outlook row. */
  const [outlookRemoved, setOutlookRemoved] = useState<{ name: string; revokeUrl: string } | null>(
    null,
  );
  /** 1Password service-account setup or token replacement form. */
  const [onePasswordSetup, setOnePasswordSetup] = useState<"connect" | "replace" | null>(null);
  /** X's setup, in the form's place as Slack's is (docs/integrations.md, "X"). */
  const [xSetup, setXSetup] = useState<{ name?: string } | null>(null);
  /**
   * Discord's setup, in the form's place as X's is (docs/integrations.md,
   * "Discord"), with the row it connected once Connect went through.
   */
  const [discordSetup, setDiscordSetup] = useState<{ connected?: string } | null>(null);
  /** A Discord row was removed here: its token works until the person resets it in Discord. */
  const [discordRemoved, setDiscordRemoved] = useState(false);
  /** An X row was removed here: X keeps the app's access until the person removes it there. */
  const [xRemoved, setXRemoved] = useState(false);
  /**
   * Where an MCP server's sign-in waits for the browser: the form that
   * connected, by its key and the server's name, or the row signing in
   * again, by its id.
   */
  const [mcpWait, setMcpWait] = useState<McpFormWait | string | null>(null);
  const mcpWaitNow = useRef(mcpWait);
  mcpWaitNow.current = mcpWait;
  const [error, setError] = useState<string | null>(null);
  /** The kind whose sign-in waits for the person's browser. */
  const [browser, setBrowser] = useState<IntegrationKind | null>(null);
  const browserRun = useRef(0);
  /** The kind whose notice is open, and what had the focus when it opened. */
  const [notice, setNotice] = useState<IntegrationKind | null>(null);
  const noticeFrom = useRef<HTMLElement | null>(null);
  /** Google's own-client setup is open (docs/integrations.md, "Google"). */
  const [setup, setSetup] = useState(false);
  /** Read-only Bank setup/linking is open, or renewing an existing bank row by id. */
  const [bankOpen, setBankOpen] = useState<string | true | null>(null);
  const bankChip = useRef<HTMLButtonElement>(null);
  const google = useGoogleAim(view);
  const { googleAt, aimedGoogle, aimGoogle, removing, setRemoving, returnRow } = google;
  const { setReturnRow, googleRows, googleAddClient, googleClient, googleRowAt } = google;
  const { googleAdd, googleHere, inFoot } = google;
  const hostSignIn = useForgeHostSignIn();
  const clickup = useClickUpSetup(loaded, setView);
  const pending = useShellStore((s) => s.pendingForgeSignIn);
  /** Remove asked of one of several accounts on a host that projects use. */
  const [forgeRemoving, setForgeRemoving] = useState<{
    id: string;
    account: ForgeSignInView;
    projects: RepoView[];
  } | null>(null);
  // The words from outside this build keeps for a while, deleted in the Data section below.
  const [kept, setKept] = useState<readonly KeptOutsideData[]>([]);
  // The rules on the inbox, so its box says whether one tells the first mate; null until read.
  const [inboxRules, setInboxRules] = useState<AutomationRule[] | null>(null);
  const firstMateName = useFirstMateName();
  const ids = useId();
  // Always allow here's places and open tasks' yeses, read again after every change of the
  // connections, since a rule change, Off or a replaced connection ends places.
  const [places, setPlaces] = useState<IntegrationPlacesView>(NO_PLACES);
  // The rule each pressed button shows until the core answers its newest press, and that press's number.
  const [pressed, setPressed] = useState(NO_PRESSES);
  const presses = useRef(new Map<string, number>());
  const connections = view.integrations;
  useEffect(() => {
    if (!loaded) return;
    if (!connections.length) {
      setPlaces(NO_PLACES);
      return;
    }
    let live = true;
    window.mikocrew.integrations
      .places()
      .then((next) => live && setPlaces(next))
      // An older home has no such request; its Settings then lists no places, as it keeps none.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [connections, loaded]);

  useEffect(() => {
    let live = true;
    void Promise.all([window.mikocrew.integrations.list(), window.mikocrew.forges.list()]).then(
      ([next, nextForges]) => {
        if (!live) return;
        setView(next);
        setForges(nextForges);
        setLoaded(true);
      },
    );
    const offIntegrations = window.mikocrew.integrations.onChange(setView);
    const offForges = window.mikocrew.forges.onChange(setForges);
    return () => {
      live = false;
      offIntegrations();
      offForges();
    };
  }, []);

  useEffect(
    () =>
      appReadExecutor().subscribe(
        "automation.list",
        {},
        {
          onValue: (value) => {
            const list = value as AutomationList;
            // Unreadable is not empty: the box says nothing it cannot tell.
            if (list.state !== "ready") return;
            setInboxRules(
              list.rules.filter(
                (rule) => rule.spec.kind === "event" && rule.spec.integration === "inbox",
              ),
            );
          },
          onError: () => {},
        },
      ),
    [],
  );

  // Read again as rows come and go: a kind's own label shows only while a row fences under it (X's).
  const rowIds = view.integrations.map((row) => row.id).join(" ");
  useEffect(() => {
    let live = true;
    void rowIds;
    void window.mikocrew.retention
      .scope()
      .then(({ kept }) => {
        if (live) setKept(kept ?? []);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [rowIds]);

  // A row's own account signs in again under its own key; Add GitHub signs in another.
  const signIn = useCallback((target: string = INTEGRATIONS_SIGN_IN_HOST) => {
    setError(null);
    setStarting(true);
    void window.mikocrew.forges
      .signIn(target)
      .catch(() => undefined)
      .finally(() => setStarting(false));
  }, []);

  // A sign-in in the browser: a second one ends the first, whose answer is
  // then nobody's, and so does Cancel.
  const signInInBrowser = useCallback(
    (kind: IntegrationKind, consent?: IntegrationSignInConsent) => {
      const run = ++browserRun.current;
      setError(null);
      setBrowser(kind);
      const target = kind === "google" ? aimedGoogle().target : undefined;
      window.mikocrew.integrations
        .signIn(kind, consent, target)
        .then(({ id, view: next }) => {
          if (browserRun.current !== run) return;
          setBrowser(null);
          setView(next);
          setEditing(null);
          setOpen(id);
          setAskUseOn(id);
        })
        .catch((caught: unknown) => {
          if (browserRun.current !== run) return;
          setBrowser(null);
          setError(caught instanceof Error ? caught.message : String(caught));
        });
    },
    [aimedGoogle],
  );
  // A kind with a notice shows it first (INF-949): its page opens only on
  // the notice's accept, and Cancel, or leaving the tab, asks nothing.
  // `fromSetup` keeps the control that opened Google's setup as the one
  // Cancel returns to, since what has the focus by then is the setup's own.
  const startBrowserSignIn = useCallback(
    (kind: IntegrationKind, fromSetup = false) => {
      if (!INTEGRATION_NOTICES[kind]) {
        signInInBrowser(kind);
        return;
      }
      setError(null);
      if (!fromSetup)
        noticeFrom.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setNotice(kind);
    },
    [signInInBrowser],
  );
  const acceptNotice = (kind: IntegrationKind) => {
    setNotice(null);
    signInInBrowser(kind, NOTICE_ACCEPTED);
  };
  const cancelNotice = () => {
    setNotice(null);
    // Keeping a client replaces the control that opened its setup: the Set up
    // Google chip by the sign-in chip, a row's Set up again by its next step.
    const row = view.integrations.find((integration) =>
      notice === "google" ? integration.id === aimedGoogle().place : integration.kind === notice,
    );
    const back = noticeFrom.current?.isConnected
      ? noticeFrom.current
      : row
        ? (document.querySelector<HTMLElement>(
            `[data-integration-row="${CSS.escape(row.id)}"] .fm-forges-action button`,
          ) ??
          document.querySelector<HTMLElement>(`[data-integration-toggle="${CSS.escape(row.id)}"]`))
        : document.querySelector<HTMLElement>(`[data-forge-chip="${notice}"]`);
    back?.focus();
  };
  const openSetup = useCallback(() => {
    setError(null);
    setNotice(null);
    noticeFrom.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSetup(true);
  }, []);
  const beginSignIn = useCallback(
    (kind: IntegrationKind, at?: GoogleAt) => {
      if (kind === "google" && at) aimGoogle(at);
      const place = aimedGoogle().place;
      const client =
        place === null
          ? view.addable.find((entry) => entry.kind === "google")?.client
          : view.integrations.find((row) => row.id === place)?.client;
      if (kind === "google" && needsSetup(client)) openSetup();
      else startBrowserSignIn(kind);
    },
    [view, aimedGoogle, aimGoogle, openSetup, startBrowserSignIn],
  );
  const cancelSetup = () => {
    setSetup(false);
    noticeFrom.current?.focus();
  };
  const setupKept = (next: IntegrationsView) => {
    setView(next);
    setSetup(false);
    startBrowserSignIn("google", true);
  };
  // The page again, for the sign-in waiting now: a kind with a notice waits
  // only once its notice was accepted, so the accept still stands.
  const signInAgain = (kind: IntegrationKind) =>
    signInInBrowser(kind, INTEGRATION_NOTICES[kind] ? NOTICE_ACCEPTED : undefined);
  const cancelBrowser = () => {
    browserRun.current++;
    setBrowser(null);
    void window.mikocrew.integrations.cancelSignIn().then(setView);
  };
  const openMcpForm = useCallback((preset: { server: IntegrationMcpAdd; go: boolean } | null) => {
    setError(null);
    // The form it replaces may still wait on its own sign-in, whose page
    // names another server: the new form offers Connect rather than the old
    // server's wait (INF-8837), and that attempt alone ends, never one
    // another window or a retry started since. An older home names no
    // attempt, so its sign-in goes on until the person ends it. A blank form
    // names no server yet, so the wait goes on until the person picks one.
    if (typeof mcpWaitNow.current === "object") setMcpWait(null);
    const attempt = preset ? takeMcpFormAttempt() : undefined;
    if (attempt)
      void window.mikocrew.integrations.cancelSignIn({ attempt }).then(setView, () => undefined);
    mcpForm.current++;
    setMcpPreset(preset);
    setSlackSetup(null);
    setOutlookSetup(null);
    setOutlookRemoved(null);
    setOnePasswordSetup(null);
    setXSetup(null);
    setDiscordSetup(null);
    setAdding(true);
  }, []);
  // Slack's setup opens in the form's place, with the form's own wait.
  const openSlackSetup = useCallback(
    (asked: { name?: string }) => {
      openMcpForm(null);
      setSlackSetup(asked);
    },
    [openMcpForm],
  );
  // Outlook's setup opens in the form's place, with the form's own wait.
  const openOutlookSetup = useCallback(
    (asked: { name?: string }) => {
      openMcpForm(null);
      setOutlookSetup(asked);
    },
    [openMcpForm],
  );
  const openXSetup = useCallback(
    (asked: { name?: string }) => {
      openMcpForm(null);
      setXSetup(asked);
    },
    [openMcpForm],
  );
  const openDiscordSetup = useCallback(() => {
    openMcpForm(null);
    setDiscordSetup({});
  }, [openMcpForm]);
  // A signed-out MCP server signs in again in the browser; its row waits meanwhile.
  const mcpSignInAgain = (id: string) => {
    setError(null);
    setMcpWait(id);
    window.mikocrew.integrations
      .signInAgain(id)
      .then(setView)
      .catch((caught: unknown) =>
        setError(caught instanceof Error ? caught.message : String(caught)),
      )
      .finally(() => setMcpWait((current) => (current === id ? null : current)));
  };
  // Read at render, so a form's own callbacks keep its key after it is replaced.
  const mcpFormKey = mcpForm.current;
  // The panel acts on the attempt it shows; an older home names none.
  const shown = view.signingIn;
  const shownAttempt = shown?.attempt ? { attempt: shown.attempt } : undefined;
  const mcpSignInWait = mcpWait !== null && shown && (
    <McpSignInWait
      signingIn={shown}
      onAgain={() => change(() => window.mikocrew.integrations.openSignInPage(shownAttempt))}
      onCancel={() => void window.mikocrew.integrations.cancelSignIn(shownAttempt).then(setView)}
    />
  );
  // A form's wait shows only its own attempt's page.
  const formWait =
    typeof mcpWait === "object" &&
    mcpWait?.form === mcpFormKey &&
    shown &&
    (shown.attempt === undefined ? shown.name === mcpWait.name : shown.attempt === mcpWait.attempt)
      ? mcpSignInWait
      : null;

  const formSigningIn = (attempt: Omit<McpFormWait, "form"> | null) =>
    setMcpWait((current) =>
      attempt !== null
        ? { form: mcpFormKey, ...attempt }
        : typeof current === "object" && current?.form === mcpFormKey
          ? null
          : current,
    );
  const formAdded = (id: string) => {
    // A replaced form's late addition leaves the form that replaced it open.
    if (mcpForm.current !== mcpFormKey) return;
    setAdding(false);
    setEditing(null);
    setOpen(id);
    setAskUseOn(id);
  };
  // A second account of a service asks once where to use it, as a new AI account does.
  useEffect(() => {
    if (askUseOn === null) return;
    const added = view.integrations.find((integration) => integration.id === askUseOn);
    if (!added) return;
    setAskUseOn(null);
    if (added.several && added.takesUseOn) setUseOnOpen(added.id);
  }, [askUseOn, view.integrations]);
  const formCancel = () => {
    setAdding(false);
    (outlookSetup
      ? outlookChip
      : slackSetup
        ? slackChip
        : xSetup
          ? xChip
          : discordSetup
            ? discordChip
            : addChip
    ).current?.focus();
  };

  // A card's Discord (`settingsItem` "discord") opens Discord's setup; nothing starts before Connect.
  const discordArrival = useShellStore((s) =>
    s.settingsItem?.section === "integrations" && /^discord(\?|$)/.test(s.settingsItem.item)
      ? s.settingsItem.item
      : null,
  );
  useEffect(() => {
    if (!discordArrival || !loaded) return;
    useShellStore.getState().clearSettingsItem();
    openDiscordSetup();
  }, [discordArrival, loaded, openDiscordSetup]);
  // A card's MCP server (`settingsItem` "mcp?name=…&runs=…") opens the form
  // filled in; connecting stays the captain's press.
  const mcpArrival = useShellStore((s) =>
    s.settingsItem?.section === "integrations" && /^mcp(\?|$)/.test(s.settingsItem.item)
      ? s.settingsItem.item
      : null,
  );
  useEffect(() => {
    if (!mcpArrival || !loaded) return;
    useShellStore.getState().clearSettingsItem();
    const asked = new URLSearchParams(mcpArrival.slice("mcp".length));
    openMcpForm({
      server: { name: asked.get("name") ?? "", runs: asked.get("runs") ?? "" },
      go: false,
    });
  }, [mcpArrival, loaded, openMcpForm]);
  const closeSetups = useCallback(() => {
    setError(null);
    setAdding(false);
    setSetup(false);
    setOnePasswordSetup(null);
  }, []);
  const eboekhouden = useEboekhoudenForm({
    loaded,
    othersOpen:
      adding || setup || bankOpen !== null || onePasswordSetup !== null || clickup.open !== null,
    closeOthers: () => {
      closeSetups();
      setBankOpen(null);
      clickup.setOpen(null);
    },
    setView,
  });
  // A card's Bank (`settingsItem` "bank") opens Bank's setup; linking stays the captain's press.
  const bankArrival = useShellStore(
    (s) => s.settingsItem?.section === "integrations" && s.settingsItem.item === "bank",
  );
  useEffect(() => {
    if (!bankArrival || !loaded) return;
    useShellStore.getState().clearSettingsItem();
    closeSetups();
    setBankOpen(true);
  }, [bankArrival, loaded, closeSetups]);
  // A card's Slack (`settingsItem` "slack?name=…") opens Slack's setup; nothing starts before Connect.
  const slackArrival = useShellStore((s) =>
    s.settingsItem?.section === "integrations" && /^slack(\?|$)/.test(s.settingsItem.item)
      ? s.settingsItem.item
      : null,
  );
  useEffect(() => {
    if (!slackArrival || !loaded) return;
    useShellStore.getState().clearSettingsItem();
    const name = new URLSearchParams(slackArrival.slice("slack".length)).get("name");
    openSlackSetup(name ? { name } : {});
  }, [slackArrival, loaded, openSlackSetup]);
  // A card's Outlook (`settingsItem` "outlook?name=…") opens Outlook's setup; nothing starts before Connect.
  const outlookArrival = useShellStore((s) =>
    s.settingsItem?.section === "integrations" && /^outlook(\?|$)/.test(s.settingsItem.item)
      ? s.settingsItem.item
      : null,
  );
  useEffect(() => {
    if (!outlookArrival || !loaded) return;
    useShellStore.getState().clearSettingsItem();
    const name = new URLSearchParams(outlookArrival.slice("outlook".length)).get("name");
    openOutlookSetup(name ? { name } : {});
  }, [outlookArrival, loaded, openOutlookSetup]);
  // A card's X (`settingsItem` "x?name=…") opens X's setup; nothing starts before Connect.
  const xArrival = useShellStore((s) =>
    s.settingsItem?.section === "integrations" && /^x(\?|$)/.test(s.settingsItem.item)
      ? s.settingsItem.item
      : null,
  );
  useEffect(() => {
    if (!xArrival || !loaded) return;
    useShellStore.getState().clearSettingsItem();
    const name = new URLSearchParams(xArrival.slice("x".length)).get("name");
    openXSetup(name ? { name } : {});
  }, [xArrival, loaded, openXSetup]);

  // A card's "Sign in to GitHub" lands here with the sign-in to start, so
  // the code is on screen when the tab opens; a card's Google sign-in opens
  // Google's notice, or its setup while no client of the person's is kept,
  // and the notice's accept opens Google's page.
  useEffect(() => {
    const github = pending ? hostOfSignInKey(pending) === INTEGRATIONS_SIGN_IN_HOST : false;
    if (!loaded || (!github && pending !== "google")) return;
    if (github && pending) {
      useShellStore.getState().clearPendingForgeSignIn();
      landOnForge({ host: INTEGRATIONS_SIGN_IN_HOST });
      // A sign-in through GitHub CLI is signed in again in GitHub CLI; its row says so.
      // A card for one of several accounts names its key, which signs that account in again.
      const row = forges.signIns.find((entry) => (entry.key ?? entry.host) === pending);
      if (row?.way !== "cli") signIn(pending);
      return;
    }
    useShellStore.getState().clearPendingForgeSignIn();
    const kind =
      view.addable.find((entry) => entry.kind === pending)?.kind ??
      view.integrations.find((row) => row.kind === pending)?.kind;
    // A card's Google sign-in names no account: the first row, or the next account with none.
    const first = view.integrations.find((row) => row.kind === "google");
    if (kind) beginSignIn(kind, kind === "google" && first ? googleRowAt(first.id) : GOOGLE_ADD);
  }, [pending, loaded, signIn, view, forges, beginSignIn, googleRowAt]);

  // The inbox has nothing to wait for: it is on when the answer comes back.
  const turnOnInbox = () => {
    setError(null);
    window.mikocrew.integrations
      .signIn("inbox")
      .then(({ view: next }) => setView(next))
      .catch((caught: unknown) =>
        setError(caught instanceof Error ? caught.message : String(caught)),
      );
  };
  const change = (run: () => Promise<IntegrationsView>) => {
    setError(null);
    run()
      .then(setView)
      .catch((caught: unknown) =>
        setError(caught instanceof Error ? caught.message : String(caught)),
      );
  };
  const configure = (id: string, patch: IntegrationSettingsPatch) =>
    change(() => window.mikocrew.integrations.configure(id, patch));
  // A rule press shows at once: the core builds every connection's whole view for
  // each change, which on a server of hundreds of actions takes a moment.
  const pressRule = (integration: IntegrationView, action: string, allowed: boolean) => {
    const key = pressKey(integration.id, action);
    const press = (presses.current.get(key) ?? 0) + 1;
    presses.current.set(key, press);
    setPressed((now) => new Map(now).set(key, allowed ? "allow" : "ask"));
    // Only the newest press of a button hands it back to the view's rule, so an
    // earlier answer never flips it back while a later press is on its way.
    const settled = () => {
      if (presses.current.get(key) !== press) return;
      presses.current.delete(key);
      setPressed((now) => {
        const next = new Map(now);
        next.delete(key);
        return next;
      });
    };
    setError(null);
    window.mikocrew.integrations
      .rule(
        integration.id,
        action,
        allowed,
        // An action's own consent token where it has one (Mollie), else the server's command revision.
        integration.actions.find((entry) => entry.name === action)?.tool ??
          integration.runsRevision,
      )
      .then((next) => {
        setView(next);
        settled();
      })
      .catch((caught: unknown) => {
        settled();
        setError(caught instanceof Error ? caught.message : String(caught));
      });
  };
  // One return check, for the Google row whose step was pressed last.
  const googleRow = googleRows.find((row) => row.id === returnRow) ?? googleRows[0];
  const googleState = googleRow && googleClientState(googleRow.client, googleRow.health);
  const googleReturn = useGoogleReturnCheck(googleState, async () => {
    if (googleRow) setView(await window.mikocrew.integrations.check(googleRow.id));
  });
  const answerOther = (add: boolean) =>
    change(async () => {
      const { id, view: next } = await window.mikocrew.integrations.answerOtherAccount(
        "google",
        add,
      );
      if (id) setOpen(id);
      return next;
    });
  const remove = (integration: IntegrationView) => {
    setRemoving(null);
    if (renaming?.id === integration.id) setRenaming(null);
    const outlookConfig =
      integration.kind === "mcp" ? parseOutlookRuns(integration.runs) : undefined;
    if (integration.kind === "mcp" && integration.runs && isXAddress(integration.runs))
      setXRemoved(true);
    if (integration.kind === "discord") setDiscordRemoved(true);
    change(() =>
      window.mikocrew.integrations.remove(integration.id).then((next) => {
        if (outlookConfig) {
          setOutlookRemoved({
            name: integration.name,
            revokeUrl: outlookRevokePage(outlookConfig.mailboxType),
          });
        }
        return next;
      }),
    );
  };

  const github = forges.signIns.find((row) => row.host === INTEGRATIONS_SIGN_IN_HOST);
  const flowHere = (forges.flow ?? forges.ended)?.host === INTEGRATIONS_SIGN_IN_HOST;
  const aside = flowHere && (
    <ForgeSignInStep
      view={{
        ...forges,
        hosts: [{ host: INTEGRATIONS_SIGN_IN_HOST, name: "GitHub" }, ...forges.hosts],
      }}
      onRetry={() => signIn()}
      githubCli={forges.githubCli === true}
    />
  );
  // On a computer that controls a first mate, a return this computer could
  // not catch is pasted instead (docs/view.md, "A sign-in that returns to the
  // first mate's computer").
  const uncaught =
    isView(thisMac) && thisMac.signInReturn && !thisMac.signInReturn.caught
      ? { mac: thisMac, id: thisMac.signInReturn.id }
      : null;
  const browserAside = browser && (
    <div className="fm-connect-aside fm-forges-aside" data-integration-signing-in={browser}>
      <div style={{ fontSize: "var(--text-sm)", color: "var(--fg-2)" }}>
        {INTEGRATIONS_BROWSER_SIGN_IN_WORDS.waiting(INTEGRATION_KIND_NAMES[browser])}
      </div>
      {browser === "google" && googleClient?.kept && (
        <div
          data-integration-sign-in-hint=""
          style={{ fontSize: "var(--text-sm)", color: "var(--fg-3)" }}
        >
          {m.integrationsGoogleSignInHint()}
        </div>
      )}
      {uncaught && (
        <ReturnPaste
          key={uncaught.id}
          mac={uncaught.mac}
          id={uncaught.id}
          name={INTEGRATION_KIND_NAMES[browser]}
        />
      )}
      <div className="fm-forges-aside-actions">
        <Button variant="secondary" size="sm" onClick={() => signInAgain(browser)}>
          {INTEGRATIONS_BROWSER_SIGN_IN_WORDS.again}
        </Button>
        <Button variant="ghost" size="sm" onClick={cancelBrowser}>
          {INTEGRATIONS_BROWSER_SIGN_IN_WORDS.cancel}
        </Button>
      </div>
    </div>
  );
  const noticeWords = notice && INTEGRATION_NOTICES[notice];
  const noticeAside = notice && noticeWords && (
    <IntegrationNoticeAside
      kind={notice}
      notice={noticeWords}
      {...(notice === "google" && isView(thisMac) && thisMac.returnsNeedUpdateThere
        ? { there: googleUpdateThereWords(thisMac) }
        : {})}
      onAccept={() => acceptNotice(notice)}
      onCancel={cancelNotice}
    />
  );

  const setupAside = setup && (
    <GoogleClientSetup
      refused={googleClient?.refused !== undefined}
      {...(googleAt.target ? { target: googleAt.target } : {})}
      onKept={setupKept}
      onCancel={cancelSetup}
    />
  );

  const { codeHosts, connections: others, inbox } = splitIntegrations(view.integrations);
  // The first mate's computer as its group and its rows name it: this computer here, its name on a computer that controls it.
  const homeName = firstMateName ?? m.placeThisComputer();
  const homeWhere = m.placeOn({ computer: homeName });
  const hostNames = [...new Set(codeHosts.map((integration) => integration.name))];
  const githubAddable = view.addable.find((entry) => entry.kind === "github");

  const connectionBlock = (integration: IntegrationView, place: IntegrationRowPlace) => {
    const client =
      integration.kind === "google"
        ? googleClientState(integration.client, integration.health)
        : undefined;
    const returning = client !== undefined && integration.id === googleRow?.id;
    const other =
      integration.kind === "google" && view.otherAccount?.connection === integration.id
        ? view.otherAccount
        : undefined;
    // One row per account: a host with several names each row's account by its login.
    const forgeHost =
      integration.host || integration.kind === "github"
        ? (integration.host ?? INTEGRATIONS_SIGN_IN_HOST)
        : undefined;
    const onHost = forges.signIns.filter((row) => row.host === forgeHost);
    const forge =
      onHost.length > 1
        ? (onHost.find((row) => row.login !== null && row.login === integration.account) ??
          onHost.find((row) => (row.key ?? row.host) === forgeHost))
        : onHost[0];
    return (
      <div key={integration.id} {...(forge ? { "data-forge-block": "" } : {})}>
        <IntegrationRow
          integration={integration}
          place={place}
          client={client}
          onClient={
            (client?.next === "open" || client?.next === "turn-on") && client.link
              ? () => {
                  setReturnRow(integration.id);
                  googleReturn.pressed(client);
                  void window.mikocrew.app.openExternal(client.link ?? "");
                }
              : client?.next === "sign-in-again"
                ? () => beginSignIn(integration.kind, googleRowAt(integration.id))
                : () => {
                    aimGoogle(googleRowAt(integration.id));
                    openSetup();
                  }
          }
          way={forge?.way}
          clientChecking={returning && googleReturn.checking}
          open={open === integration.id}
          busy={
            integration.kind === "github"
              ? starting
              : integration.kind === "mcp"
                ? mcpWait === integration.id
                : browser === integration.kind && googleHere(integration.kind, integration.id)
          }
          onToggle={() => {
            setEditing(null);
            setOpen((current) => (current === integration.id ? null : integration.id));
          }}
          onEditCommand={
            integration.runsRevision && integration.runs && editing?.id !== integration.id
              ? (trigger) => {
                  setEditing({ id: integration.id, trigger });
                  setOpen(integration.id);
                }
              : undefined
          }
          // Several sign-ins at one bank, such as two PayPal accounts, need names of the person's own.
          onRename={
            integration.kind === "bank" && renaming?.id !== integration.id
              ? (trigger) => setRenaming({ id: integration.id, trigger })
              : undefined
          }
          onSignIn={
            integration.kind === "github"
              ? () => signIn(forge?.key ?? INTEGRATIONS_SIGN_IN_HOST)
              : integration.kind === "mcp"
                ? () => mcpSignInAgain(integration.id)
                : integration.kind === "bank"
                  ? () => {
                      setError(null);
                      setBankOpen(integration.id);
                    }
                  : integration.kind === "clickup"
                    ? () => clickup.setOpen(integration.id)
                    : integration.kind === "eboekhouden"
                      ? () => eboekhouden.replace(integration.id)
                      : integration.kind === "discord"
                        ? // A bot signs in again with a new token, pasted in the field under its row.
                          () =>
                            document
                              .querySelector<HTMLInputElement>(
                                `[data-integration-discord-new-token="${CSS.escape(integration.id)}"]`,
                              )
                              ?.focus()
                        : integration.host
                          ? () => hostSignIn.connect(integration.host ?? "")
                          : () =>
                              beginSignIn(
                                integration.kind,
                                integration.kind === "google"
                                  ? googleRowAt(integration.id)
                                  : undefined,
                              )
          }
          onCheck={() => change(() => window.mikocrew.integrations.check(integration.id))}
          onPause={(paused) => configure(integration.id, { paused })}
          onRemove={() => {
            // Removing a Google account deletes the Google content read through every one, so
            // with another Google row standing the remove waits for its confirm.
            if (integration.kind === "google" && googleRows.length > 1) {
              setRemoving(integration.id);
              return;
            }
            // One of several code-host accounts that projects use asks first where they go.
            if (forge && onHost.length > 1 && forge.projects > 0) {
              void window.mikocrew.repos
                .list()
                .then((repos) => {
                  const using = projectsUsing(forge, repos);
                  if (using.length === 0) remove(integration);
                  else setForgeRemoving({ id: integration.id, account: forge, projects: using });
                })
                .catch((caught: unknown) =>
                  setError(caught instanceof Error ? caught.message : String(caught)),
                );
              return;
            }
            remove(integration);
          }}
          useOn={
            integration.takesUseOn
              ? {
                  projects: choicesForUseOn(useOnProjects, integration.useOn),
                  onOpen: () => setUseOnOpen(integration.id),
                }
              : undefined
          }
        />
        {useOnOpen === integration.id && integration.takesUseOn && (
          <UseOnPanel
            account={integration.name}
            useOn={integration.useOn}
            offer={{
              projects: choicesForUseOn(useOnProjects, integration.useOn),
              // The write's own refusal rejects, so the picker stays open with its words.
              onSave: (projects) =>
                window.mikocrew.integrations
                  .configure(integration.id, { useOn: projects })
                  .then(setView),
            }}
            onClose={() => setUseOnOpen(null)}
          />
        )}
        {forgeRemoving?.id === integration.id && forge && (
          <AccountRemoval
            account={forgeRemoving.account}
            others={onHost.filter(
              (row): row is typeof row & { user: string } =>
                !!row.user && row.user !== forgeRemoving.account.user,
            )}
            projects={forgeRemoving.projects}
            onDone={() => {
              setForgeRemoving(null);
              remove(integration);
            }}
            onCancel={() => setForgeRemoving(null)}
          />
        )}
        {integration.kind === "discord" && (
          <DiscordRowDetail integration={integration} onView={setView} />
        )}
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
            {(returning ? googleReturn.detail : undefined) ?? client.detail}
          </p>
        )}
        {integration.kind === "google" && (
          <p
            className="fm-integrations-renamed"
            role="status"
            aria-live="polite"
            data-integration-client-cleared={integration.id}
          >
            {returning ? googleReturn.cleared : ""}
          </p>
        )}
        {integration.kind === "clickup" && clickup.open === integration.id && (
          <ClickUpSetup
            key={`replace-${integration.id}`}
            replace
            onConnected={clickup.connected}
            onCancel={() => clickup.setOpen(null)}
          />
        )}
        {renaming?.id === integration.id && (
          <IntegrationRename
            name={integration.name}
            onSave={async (name) => {
              setView(await window.mikocrew.integrations.configure(integration.id, { name }));
            }}
            onClose={() => {
              setRenaming(null);
              focusWithRing(renaming.trigger);
            }}
          />
        )}
        <EboekhoudenForm form={eboekhouden} row={integration.id} />
        {integration.kind === "bank" && bankOpen === integration.id && (
          <BankSetup
            key={`renew-${integration.id}`}
            appKept={true}
            renew={integration}
            onAppSaved={setView}
            onLinked={(id, next) => {
              setView(next);
              setBankOpen(null);
              setOpen(id);
            }}
            onCancel={() => setBankOpen(null)}
          />
        )}
        {removing === integration.id && (
          <GoogleRemoveConfirm
            integration={integration}
            onRemove={() => remove(integration)}
            onCancel={() => setRemoving(null)}
          />
        )}
        {other && (
          <GoogleOtherAccount integration={integration} other={other} onAnswer={answerOther} />
        )}
        {open === integration.id &&
          editing?.id === integration.id &&
          integration.runsRevision &&
          integration.runs && (
            <OutlookAreasEditor
              runs={integration.runs}
              revision={integration.runsRevision}
              onClose={() => {
                setEditing(null);
                focusWithRing(editing.trigger);
              }}
              onSave={async (runs, expected) => {
                const next = await window.mikocrew.integrations.configure(integration.id, {
                  runs,
                  expected,
                });
                if (!next.refreshPending) setView(next);
                setError(next.refreshPending ? m.integrationsMcpEditRefreshPending() : null);
              }}
            />
          )}
        {integration.kind === "onepassword" && integration.onepassword && (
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
            {integration.onepassword.mode === "desktop" ? (
              <>
                <p style={{ margin: 0 }} data-onepassword-account-linked="">
                  {m.integrationsOnePasswordAccountLinked({
                    account: integration.onepassword.account ?? "",
                  })}
                </p>
                <p style={{ margin: 0, color: "var(--fg-2)" }} data-onepassword-account-advice="">
                  {m.integrationsOnePasswordAccountAdvice()}
                </p>
              </>
            ) : (
              <>
                <p style={{ margin: 0 }} data-onepassword-vaults="">
                  {integration.onepassword.vaults.length > 0
                    ? m.integrationsOnePasswordVaults({
                        vaults: formatList(integration.onepassword.vaults.map((v) => v.name)),
                      })
                    : m.integrationsOnePasswordNoVaults()}
                </p>
                <p style={{ margin: 0, color: "var(--fg-2)" }} data-onepassword-readonly-advice="">
                  {m.integrationsOnePasswordReadOnlyAdvice()}
                </p>
                {integration.onepassword.multiVault && (
                  <p
                    style={{ margin: 0, color: "var(--warn)" }}
                    role="status"
                    data-onepassword-warn-multi=""
                  >
                    {m.integrationsOnePasswordWarnMultiVault({
                      count: String(integration.onepassword.vaults.length),
                    })}
                  </p>
                )}
              </>
            )}
            <p style={{ margin: 0, color: "var(--fg-3)" }} data-onepassword-no-actions="">
              {m.integrationsOnePasswordNoActions()}
            </p>
            <div style={{ display: "flex", gap: "var(--space-2)" }}>
              {integration.onepassword.mode !== "desktop" && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  data-onepassword-replace=""
                  onClick={() => setOnePasswordSetup("replace")}
                >
                  {m.integrationsOnePasswordReplace()}
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-onepassword-disconnect=""
                onClick={() => change(() => window.mikocrew.integrations.remove(integration.id))}
              >
                {m.integrationsOnePasswordDisconnect()}
              </Button>
            </div>
            {onePasswordSetup === "replace" && (
              <OnePasswordSetup
                replace
                onConnected={(next) => {
                  setView(next);
                  setOnePasswordSetup(null);
                }}
                onCancel={() => setOnePasswordSetup(null)}
              />
            )}
          </div>
        )}
        {open === integration.id && integration.kind !== "onepassword" && (
          <IntegrationActions
            integration={integration}
            places={places}
            onForget={(action, scope) => {
              setError(null);
              window.mikocrew.integrations
                .forgetPlace(integration.id, action, scope)
                .then(setPlaces)
                .catch((caught: unknown) =>
                  setError(caught instanceof Error ? caught.message : String(caught)),
                );
            }}
            pressed={pressed}
            onRule={(name, allowed) => pressRule(integration, name, allowed)}
            onRules={
              integrationGroupsSettable(thisMac)
                ? (choice) =>
                    change(() => window.mikocrew.integrations.rules(integration.id, choice))
                : undefined
            }
            onAction={(name, enabled) => {
              const tool = integration.actions.find((action) => action.name === name)?.tool;
              configure(integration.id, {
                actions: { [name]: enabled },
                ...(tool ? { actionTools: { [name]: tool } } : {}),
              });
            }}
            onGroupRule={(effect, allowed) => {
              setError(null);
              return window.mikocrew.integrations
                .groupRule(integration.id, effect, allowed, integration.runsRevision)
                .then(setView)
                .catch((caught: unknown) => {
                  setError(caught instanceof Error ? caught.message : String(caught));
                  throw caught;
                });
            }}
          />
        )}
        {open === integration.id && forge?.way === "cli" && (
          // The app's git keeps its own sign-ins from crewmates; GitHub CLI's stays readable to them.
          <p className="fm-integrations-runs" data-integration-cli-reach={integration.id}>
            {m.settingsIntegrationsCliCrewReach()}
          </p>
        )}
        {open === integration.id &&
          integration.kind === "mcp" &&
          integration.runs &&
          editing?.id !== integration.id && (
            // The whole command, which the row's line never draws: it can hold a key's name or a path.
            <p className="fm-integrations-runs miko-mono" data-integration-runs={integration.id}>
              {integration.runs}
            </p>
          )}
        {open === integration.id && integration.secrets && (
          <IntegrationKeys
            integration={integration}
            onSave={(slot, value) =>
              change(() => window.mikocrew.integrations.secret(integration.id, slot, value))
            }
          />
        )}
        {forge && <CommitsAs connection={forge} hostName={integration.name} where={homeWhere} />}
        {integration.host && hostSignIn.asideFor(integration.host)}
        {integration.kind === "github" && aside}
        {integration.kind === "google" && googleAt.place === integration.id && setupAside}
        {notice === integration.kind && googleHere(notice, integration.id) && noticeAside}
        {browser === integration.kind && googleHere(browser, integration.id) && browserAside}
        {mcpWait === integration.id && mcpSignInWait && (
          <div className="fm-connect-aside fm-forges-aside">{mcpSignInWait}</div>
        )}
      </div>
    );
  };

  const homeFoot = (githubAddable ||
    hostSignIn.hasChips ||
    hostSignIn.footOpen ||
    (!github && aside)) && (
    <>
      {(githubAddable || hostSignIn.hasChips) && (
        <div className="fm-connect-chips" data-connect-chips="foot">
          {githubAddable && (
            <span data-integration-add="github" style={{ display: "contents" }}>
              <HostChip
                host={{ host: INTEGRATIONS_SIGN_IN_HOST, name: githubAddable.name }}
                busy={starting || forges.flow?.host === INTEGRATIONS_SIGN_IN_HOST}
                onConnect={() => signIn()}
              />
            </span>
          )}
          {hostSignIn.chips}
        </div>
      )}
      {hostSignIn.foot}
      {!github && aside}
    </>
  );

  const connectionKinds = view.addable.filter(
    (entry) =>
      !isServerIntegration(entry.kind) &&
      entry.kind !== "inbox" &&
      entry.kind !== "github" &&
      entry.kind !== "discord",
  );
  const discordAddable = view.addable.some((entry) => entry.kind === "discord");
  const mcpAddable = view.addable.some((entry) => entry.kind === "mcp");
  const bankAppKept =
    view.addable.find((entry) => entry.kind === "bank")?.client?.kept === true ||
    view.integrations.some((row) => row.kind === "bank" && row.client?.kept === true);
  const onePasswordConnected = view.integrations.some((row) => row.kind === "onepassword");
  const xOffered = !isView(thisMac) || thisMac.xIntegration === true;
  const connectionsFootOpen =
    connectionKinds.length > 0 ||
    !onePasswordConnected ||
    onePasswordSetup === "connect" ||
    discordAddable ||
    adding ||
    bankOpen === true ||
    clickup.open === true ||
    eboekhouden.open === true ||
    (setup && googleAt.place === null) ||
    (notice !== null && inFoot(notice)) ||
    (browser !== null && inFoot(browser));

  return (
    <section
      data-integrations=""
      style={{ display: "flex", flexDirection: "column", gap: ROW_GAP }}
    >
      <div>
        <div style={{ fontSize: "var(--text-md)", color: "var(--fg-1)", fontWeight: 500 }}>
          {INTEGRATIONS_WORDS.title}
        </div>
        {codeHosts.length + others.length > 0 && (
          <div style={{ fontSize: "var(--text-sm)", color: "var(--fg-3)", marginTop: LABEL_GAP }}>
            {INTEGRATIONS_WORDS.intro}
          </div>
        )}
      </div>
      <SettingError error={error} />
      {/* Each computer's own sign-ins where projects live, the first mate's computer first (docs/forge.md, "A computer's own sign-in"). */}
      <section
        className="fm-forges-box"
        data-integrations-list=""
        data-forge-places=""
        aria-labelledby={`${ids}-places`}
      >
        <div className="fm-private-sites-head">
          <div id={`${ids}-places`} className="fm-integrations-inbox-title">
            {m.settingsIntegrationsPlacesTitle()}
          </div>
          {codeHosts.length > 0 && (
            <p className="fm-integrations-door-lead">{m.settingsIntegrationsPlacesLead()}</p>
          )}
        </div>
        <ComputerGroup
          id="home"
          quiet={codeHosts.length === 0}
          label={homeName}
          line={
            hostNames.length > 0
              ? m.settingsIntegrationsHomeLine({
                  count: hostNames.length,
                  hosts: formatList(hostNames),
                })
              : m.settingsIntegrationsHomeLineNone()
          }
          foot={homeFoot}
        >
          {codeHosts.map((integration) =>
            connectionBlock(integration, { codeHost: true, where: homeWhere }),
          )}
        </ComputerGroup>
        <DeviceForgeRows />
      </section>
      <section
        className="fm-forges-box"
        data-integrations-connections=""
        aria-labelledby={`${ids}-connections`}
      >
        <div className="fm-private-sites-head">
          <div id={`${ids}-connections`} className="fm-integrations-inbox-title">
            {m.settingsIntegrationsConnectionsTitle()}
          </div>
          {others.length > 0 && (
            <p className="fm-integrations-door-lead">{m.settingsIntegrationsConnectionsLead()}</p>
          )}
        </div>
        {others.map((integration) => connectionBlock(integration, { where: homeWhere }))}
        {discordRemoved && (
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
        {xRemoved && (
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
        {connectionsFootOpen && (
          <div className="fm-forges-add">
            {(connectionKinds.length > 0 || discordAddable) && (
              <div className="fm-connect-chips" data-connect-chips="connections">
                {connectionKinds.map((kind) => (
                  <span
                    key={kind.kind}
                    data-integration-add={kind.kind}
                    style={{ display: "contents" }}
                  >
                    {kind.kind === "mcp" ? (
                      <button
                        ref={addChip}
                        type="button"
                        className="fm-connect-chip"
                        aria-label={INTEGRATIONS_MCP_WORDS.title}
                        aria-expanded={
                          adding &&
                          slackSetup === null &&
                          outlookSetup === null &&
                          xSetup === null &&
                          discordSetup === null
                        }
                        onClick={() => openMcpForm(null)}
                      >
                        {plusIcon}
                        <span>{INTEGRATIONS_MCP_WORDS.add}</span>
                      </button>
                    ) : kind.kind === "bank" ? (
                      <button
                        ref={bankChip}
                        type="button"
                        className="fm-connect-chip"
                        data-forge-chip="bank"
                        aria-expanded={bankOpen === true}
                        onClick={() => {
                          closeSetups();
                          setBankOpen((cur) => (cur === true ? null : true));
                        }}
                      >
                        {plusIcon}
                        <span>{m.integrationsBankChip()}</span>
                      </button>
                    ) : kind.kind === "clickup" ? (
                      <ClickUpChip
                        name={kind.name}
                        setup={clickup}
                        onPress={() => {
                          setError(null);
                          setAdding(false);
                          setSetup(false);
                          setOnePasswordSetup(null);
                          setBankOpen(null);
                        }}
                      />
                    ) : kind.kind === "eboekhouden" ? (
                      <EboekhoudenChip form={eboekhouden} />
                    ) : kind.kind === "google" && needsSetup(googleAddClient) ? (
                      <button
                        type="button"
                        className="fm-connect-chip"
                        data-forge-chip={kind.kind}
                        aria-expanded={setup && googleAt.place === null}
                        disabled={browser === kind.kind}
                        onClick={() => {
                          aimGoogle(googleAdd());
                          openSetup();
                        }}
                      >
                        {plusIcon}
                        <span>{kind.name}</span>
                      </button>
                    ) : (
                      <HostChip
                        host={{ host: kind.kind, name: kind.name }}
                        busy={browser === kind.kind && googleHere(kind.kind, null)}
                        onConnect={() =>
                          beginSignIn(kind.kind, kind.kind === "google" ? googleAdd() : undefined)
                        }
                      />
                    )}
                  </span>
                ))}
                {/* A pick stays after the first account; another one asks for its own name first. */}
                {mcpAddable &&
                  MCP_SIGN_IN_PICKS.map((pick) => (
                    <button
                      key={pick.runs}
                      type="button"
                      className="fm-connect-chip"
                      data-integration-mcp-pick={pick.name}
                      aria-label={m.integrationsMcpAdd({ name: pick.name })}
                      onClick={() =>
                        openMcpForm(
                          view.integrations.some(
                            (row) => row.kind === "mcp" && row.runs === pick.runs,
                          )
                            ? { server: { name: "", runs: pick.runs }, go: false }
                            : { server: pick, go: true },
                        )
                      }
                    >
                      <ChipLead name={pick.name} plus={plusIcon} />
                      <span>{pick.name}</span>
                    </button>
                  ))}
                {/* Built-in read-only Mollie MCP pick (docs/integrations.md, "Mollie"). */}
                {mcpAddable && showsMollieChip(thisMac, view.integrations) && (
                  <button
                    type="button"
                    className="fm-connect-chip"
                    data-integration-mcp-pick={MOLLIE_NAME}
                    aria-label={m.integrationsMcpAdd({ name: MOLLIE_NAME })}
                    onClick={() =>
                      openMcpForm({
                        server: { name: MOLLIE_NAME, runs: MOLLIE_MCP_ADDRESS },
                        go: true,
                      })
                    }
                  >
                    {plusIcon}
                    <span>{MOLLIE_NAME}</span>
                  </button>
                )}
                {/* Built-in Rentman MCP pick (docs/integrations.md, "Rentman"). */}
                {mcpAddable && showsRentmanChip(thisMac, view.integrations) && (
                  <button
                    type="button"
                    className="fm-connect-chip"
                    data-integration-mcp-pick={RENTMAN_NAME}
                    aria-label={m.integrationsMcpAdd({ name: RENTMAN_NAME })}
                    onClick={() =>
                      openMcpForm({
                        server: { name: RENTMAN_NAME, runs: RENTMAN_MCP_ADDRESS },
                        go: true,
                      })
                    }
                  >
                    {plusIcon}
                    <span>{RENTMAN_NAME}</span>
                  </button>
                )}
                {/* Slack signs in only with the team's own app; a second workspace adds another row. */}
                {mcpAddable && (!isView(thisMac) || thisMac.mcpOwnApps === true) && (
                  <button
                    ref={slackChip}
                    type="button"
                    className="fm-connect-chip"
                    data-integration-slack=""
                    aria-label={m.integrationsMcpAdd({ name: SLACK_NAME })}
                    aria-expanded={adding && slackSetup !== null}
                    onClick={() => openSlackSetup({})}
                  >
                    {plusIcon}
                    <span>{SLACK_NAME}</span>
                  </button>
                )}
                {/* Built-in local Outlook connector (docs/integrations.md, "Outlook"). */}
                {mcpAddable && (!isView(thisMac) || thisMac.outlookConnector === true) && (
                  <button
                    ref={outlookChip}
                    type="button"
                    className="fm-connect-chip"
                    data-integration-outlook=""
                    aria-label={m.integrationsMcpAdd({ name: OUTLOOK_NAME })}
                    aria-expanded={adding && outlookSetup !== null}
                    onClick={() => openOutlookSetup({})}
                  >
                    {plusIcon}
                    <span>{OUTLOOK_NAME}</span>
                  </button>
                )}
                {!onePasswordConnected && (
                  <button
                    type="button"
                    className="fm-connect-chip"
                    data-integration-connect="onepassword"
                    aria-expanded={onePasswordSetup === "connect"}
                    onClick={() => {
                      setAdding(false);
                      setSlackSetup(null);
                      setOutlookSetup(null);
                      setXSetup(null);
                      setDiscordSetup(null);
                      setOnePasswordSetup(onePasswordSetup === "connect" ? null : "connect");
                    }}
                  >
                    {plusIcon}
                    <span>{INTEGRATION_KIND_NAMES.onepassword}</span>
                  </button>
                )}
                {/* X signs in only with the person's own app; another account adds another row. */}
                {mcpAddable && xOffered && (
                  <button
                    ref={xChip}
                    type="button"
                    className="fm-connect-chip"
                    data-integration-x=""
                    aria-label={m.integrationsMcpAdd({ name: X_NAME })}
                    aria-expanded={adding && xSetup !== null}
                    onClick={() => openXSetup({})}
                  >
                    {plusIcon}
                    <span>{X_NAME}</span>
                  </button>
                )}
                {/* Discord connects a bot of the person's own; another bot adds another row. */}
                {discordAddable && (
                  <button
                    ref={discordChip}
                    type="button"
                    className="fm-connect-chip"
                    data-integration-discord=""
                    aria-label={m.integrationsMcpAdd({ name: DISCORD_NAME })}
                    aria-expanded={adding && discordSetup !== null}
                    onClick={openDiscordSetup}
                  >
                    {plusIcon}
                    <span>{m.integrationsDiscordChip()}</span>
                  </button>
                )}
              </div>
            )}
            {onePasswordSetup === "connect" && !onePasswordConnected && (
              <OnePasswordSetup
                onConnected={(next) => {
                  setView(next);
                  setOnePasswordSetup(null);
                }}
                onCancel={() => setOnePasswordSetup(null)}
              />
            )}
            {adding && slackSetup && (
              <SlackSetup
                key={mcpForm.current}
                name={slackSetup.name}
                attempts={!isView(thisMac) || thisMac.signInAttempts === true}
                waiting={formWait}
                onSigningIn={formSigningIn}
                onAdded={formAdded}
                onCancel={formCancel}
              />
            )}
            {adding && outlookSetup && (
              <OutlookSetup
                key={mcpForm.current}
                name={outlookSetup.name}
                attempts={!isView(thisMac) || thisMac.signInAttempts === true}
                waiting={formWait}
                onSigningIn={formSigningIn}
                onAdded={formAdded}
                onCancel={formCancel}
              />
            )}
            {adding && xSetup && (
              <XSetup
                key={mcpForm.current}
                name={xSetup.name}
                kept={view.integrations
                  .filter((row) => row.kind === "mcp" && row.runs && isXAddress(row.runs))
                  .map((row) => ({ id: row.id, name: row.name }))}
                attempts={!isView(thisMac) || thisMac.signInAttempts === true}
                waiting={formWait}
                onSigningIn={formSigningIn}
                onAdded={formAdded}
                onCancel={formCancel}
              />
            )}
            {adding && discordSetup && (
              <DiscordSetup
                key={mcpForm.current}
                connected={view.integrations.find((row) => row.id === discordSetup.connected)}
                onAdded={(id, next) => {
                  setView(next);
                  setDiscordSetup({ connected: id });
                }}
                onView={setView}
                onDone={() => {
                  const connected = discordSetup.connected;
                  setAdding(false);
                  setDiscordSetup(null);
                  if (connected) setOpen(connected);
                  else discordChip.current?.focus();
                }}
              />
            )}
            {adding && !slackSetup && !outlookSetup && !xSetup && !discordSetup && (
              <McpAddForm
                key={mcpForm.current}
                preset={mcpPreset}
                attempts={!isView(thisMac) || thisMac.signInAttempts === true}
                ownApps={!isView(thisMac) || thisMac.mcpOwnApps === true}
                waiting={formWait}
                onSigningIn={formSigningIn}
                onAdded={formAdded}
                onCancel={formCancel}
              />
            )}
            {outlookRemoved && !adding && (
              <div
                className="fm-connect-aside fm-forges-aside"
                role="status"
                aria-live="polite"
                data-integration-outlook-removed=""
              >
                <div className="fm-integrations-notice">
                  <p className="fm-integrations-notice-lead">
                    {m.integrationsOutlookRemovedNotice({ name: outlookRemoved.name })}
                  </p>
                  <div className="fm-forges-aside-actions">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        void window.mikocrew.app.openExternal(outlookRemoved.revokeUrl)
                      }
                    >
                      {m.integrationsOutlookRevokeOpen()}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setOutlookRemoved(null)}>
                      {m.settingsAddProjectClose()}
                    </Button>
                  </div>
                </div>
              </div>
            )}
            <EboekhoudenForm form={eboekhouden} />
            {bankOpen === true && (
              <BankSetup
                key="new-bank"
                appKept={bankAppKept}
                onAppSaved={setView}
                onLinked={(id, next) => {
                  setView(next);
                  setBankOpen(null);
                  setOpen(id);
                }}
                onCancel={() => {
                  setBankOpen(null);
                  bankChip.current?.focus();
                }}
              />
            )}
            {clickup.open === true && (
              <ClickUpSetup
                key="new-clickup"
                onConnected={clickup.connected}
                onCancel={() => {
                  clickup.setOpen(null);
                  clickup.chip.current?.focus();
                }}
              />
            )}
            {googleAt.place === null && setupAside}
            {notice && inFoot(notice) && noticeAside}
            {browser && inFoot(browser) && browserAside}
          </div>
        )}
      </section>
      <InboxSection
        inbox={inbox}
        rules={inboxRules}
        loaded={loaded}
        onTurn={(on) => {
          // The switch is the inbox's pause once it is kept (INF-1567).
          if (inbox) configure(inbox.id, { paused: !on });
          else if (on) turnOnInbox();
        }}
        onLink={() => change(() => window.mikocrew.integrations.linkInbox())}
      />
      {/* What task browsers may reach beyond public websites (docs/task-browser.md). */}
      <PrivateSitesSection />
      {(kept.length > 0 || inbox) && (
        // A section is 32 above, and the tab's column already spaces each child by 12.
        <div data-integrations-data="" style={{ marginTop: `calc(${SECTION_GAP} - ${ROW_GAP})` }}>
          <SectionLabel>{INTEGRATIONS_WORDS.data}</SectionLabel>
          {xOffered ? (
            kept.map((entry) => (
              <OutsideDataRow key={entry.label} kept={[entry]} label={entry.label} />
            ))
          ) : (
            <OutsideDataRow kept={kept} />
          )}
          {inbox && (
            <InboxDeleteRow
              onDelete={() =>
                window.mikocrew.integrations.remove(inbox.id).then((next) => setView(next))
              }
            />
          )}
        </div>
      )}
    </section>
  );
}
