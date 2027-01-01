import type { PressClass } from "./changePresses";
import type { ViewInvokeChannel } from "./ipc";

/** Drawn over the view its section saves, by the one writer of saved views (src/renderer/src/settings/settingSave.ts). */
// i18n-exempt: the name of what a press is drawn over, for the table's check, never shown
const SAVED_VIEW = { shows: "at-press", over: "saved view" } as const;
const working = (why: string) => ({ shows: "working", why }) as const;
const nothing = (why: string) => ({ shows: "nothing", why }) as const;

// i18n-exempt: a reason the table's check and its readers read, never shown
const SIGN_IN = working(
  "The service's own page and the first mate's computer say how a sign-in ends",
);
// i18n-exempt: a reason the table's check and its readers read, never shown
const CHECKED_FIRST = working("The first mate's computer tries what was given before it keeps it");
// i18n-exempt: a reason the table's check and its readers read, never shown
const OTHER_COMPUTER = working("Another computer has to do it, and its row says how that goes");
// i18n-exempt: a reason the table's check and its readers read, never shown
const HOME_MOVES = working("The first mate's computer starts, stops or refuses a move of the home");
// i18n-exempt: a reason the table's check and its readers read, never shown
const HOME_ASKS = working("The first mate's computer reads or runs something to answer");
// i18n-exempt: a reason the table's check and its readers read, never shown
const NEEDS_CONFIRMING = working(
  "The computer the secrets live on may first ask for a confirmation",
);
// i18n-exempt: a reason the table's check and its readers read, never shown
const OLD_NAME = nothing("An older window's own name for a sign-in on a computer, still answered");
// i18n-exempt: a reason the table's check and its readers read, never shown
const APP_ITSELF = nothing("The app sends it by itself, at no press in the window");
// i18n-exempt: a reason the table's check and its readers read, never shown
const PHONE = nothing("Only a phone app sends it");
// i18n-exempt: a reason the table's check and its readers read, never shown
const CREW = nothing("Only the crew sends it, and the window hears the change like any other");
// i18n-exempt: a reason the table's check and its readers read, never shown
const NOTED = nothing("A note that something was seen, which no view shows");

/**
 * How the window shows each Settings change, sign-ins, devices, models,
 * secrets, upkeep, projects and automation included (./changePresses.ts). A
 * request whose press is drawn in one use and only its answer known in
 * another, such as an edited rule and a new one, is classed by the first.
 */
// i18n-exempt: reasons the table's check and its readers read, never shown
export const SETTINGS_CHANGE_PRESSES = {
  // Projects
  "miko:repos:configure": SAVED_VIEW,
  "miko:repos:remove": SAVED_VIEW,
  "miko:devices:runs-on": SAVED_VIEW,
  "miko:projects:rename": SAVED_VIEW,
  "miko:projects:tags": SAVED_VIEW,
  "miko:repos:setup": CHECKED_FIRST,
  "miko:repos:folder:set": CHECKED_FIRST,
  "miko:repos:move": HOME_ASKS,
  "miko:repos:apply-file-settings": HOME_ASKS,
  "miko:repos:batch-answer": HOME_ASKS,
  "miko:projects:suggest-tags": HOME_ASKS,
  "miko:projects:tag-check": HOME_ASKS,
  "miko:repos:batch-control": CREW,

  // Devices, and the home's move and copies
  "miko:devices:rename": SAVED_VIEW,
  "miko:devices:set-ability": SAVED_VIEW,
  "miko:devices:set-scheduler": SAVED_VIEW,
  "miko:devices:set-hours": SAVED_VIEW,
  "miko:devices:remove": SAVED_VIEW,
  "miko:devices:keep": SAVED_VIEW,
  "miko:devices:added-address:remove": HOME_ASKS,
  "miko:standby:name": SAVED_VIEW,
  "miko:devices:invite": HOME_ASKS,
  "miko:devices:stop": HOME_ASKS,
  "miko:devices:tailscale:set": HOME_ASKS,
  "miko:devices:tailscale:logout": HOME_ASKS,
  "miko:devices:add": OTHER_COMPUTER,
  "miko:devices:update": OTHER_COMPUTER,
  "miko:devices:carry-on": OTHER_COMPUTER,
  "miko:devices:update-later": OTHER_COMPUTER,
  "miko:devices:restart": OTHER_COMPUTER,
  "miko:devices:try-again": OTHER_COMPUTER,
  "miko:devices:fix-work": OTHER_COMPUTER,
  "miko:devices:update-app": OTHER_COMPUTER,
  "miko:devices:change-address": OTHER_COMPUTER,
  "miko:devices:address:set": OTHER_COMPUTER,
  "miko:devices:stop-command": OTHER_COMPUTER,
  "miko:home-move:start": HOME_MOVES,
  "miko:home-move:cancel": HOME_MOVES,
  "miko:home-move:start-here": HOME_MOVES,
  "miko:home-move:look-for-space": HOME_MOVES,
  "miko:standby:keep-secrets": NEEDS_CONFIRMING,
  "miko:standby:keep-home": HOME_MOVES,
  "miko:standby:other-home": APP_ITSELF,
  "miko:devices:push": PHONE,
  "miko:devices:fold": APP_ITSELF,
  "miko:devices:work-setup": APP_ITSELF,
  "miko:devices:app-follow": APP_ITSELF,
  "miko:devices:added-address:add": APP_ITSELF,
  "miko:view:answer": APP_ITSELF,
  "miko:browsers:remove": SAVED_VIEW,
  "miko:browsers:invite": HOME_ASKS,
  "miko:browsers:stop": HOME_ASKS,
  "miko:browsers:tailscale-certificate": HOME_ASKS,
  "miko:browsers:any-device": HOME_ASKS,
  "miko:browsers:push": HOME_ASKS,
  "miko:browsers:push-key": HOME_ASKS,
  "miko:browsers:frame-mount": APP_ITSELF,
  "miko:browsers:frame-unmount": APP_ITSELF,

  // Accounts and other sign-ins
  "miko:accounts:remove": SAVED_VIEW,
  "miko:accounts:rename": SAVED_VIEW,
  "miko:accounts:set-enabled": SAVED_VIEW,
  "miko:accounts:keep-going": SAVED_VIEW,
  "miko:accounts:budget": SAVED_VIEW,
  "miko:accounts:use-on": SAVED_VIEW,
  "miko:accounts:use-saved-resets": SAVED_VIEW,
  "miko:accounts:pin": SAVED_VIEW,
  "miko:accounts:try-again": SAVED_VIEW,
  "miko:accounts:allowance-reader": CHECKED_FIRST,
  "miko:accounts:allowance-reader-check": HOME_ASKS,
  "miko:accounts:use-saved-reset": HOME_ASKS,
  "miko:accounts:add": SIGN_IN,
  "miko:accounts:sign-in": SIGN_IN,
  "miko:auth:prompt-reply": SIGN_IN,
  "miko:auth:cancel": SIGN_IN,
  "miko:accounts:custom:connect": CHECKED_FIRST,
  "miko:accounts:custom:prepare": CHECKED_FIRST,
  "miko:accounts:custom:check": CHECKED_FIRST,
  "miko:accounts:custom:discover": CHECKED_FIRST,
  "miko:accounts:custom:save": CHECKED_FIRST,
  "miko:accounts:custom:recheck": CHECKED_FIRST,
  "miko:accounts:custom:file:set": CHECKED_FIRST,
  "miko:accounts:custom:cancel": nothing("The form it belongs to has already closed in the window"),
  "miko:devices:sign-in": OLD_NAME,
  "miko:devices:sign-in:answer": OLD_NAME,
  "miko:devices:sign-in:cancel": OLD_NAME,
  "miko:devices:sign-out": OLD_NAME,
  "miko:devices:forge-sign-in": OLD_NAME,
  "miko:devices:forge-sign-in-cli": OLD_NAME,
  "miko:devices:forge-sign-in-key": OLD_NAME,
  "miko:devices:forge-sign-in-browser": OLD_NAME,
  "miko:devices:forge-sign-out": OLD_NAME,
  "miko:devices:custom:connect": OLD_NAME,
  "miko:devices:custom:check": OLD_NAME,
  "miko:devices:custom:discover": OLD_NAME,
  "miko:devices:custom:cancel": OLD_NAME,
  "miko:devices:custom:save": OLD_NAME,
  "miko:devices:custom:recheck": OLD_NAME,
  "miko:forges:commit-identity": SAVED_VIEW,
  "miko:forges:sign-in": SIGN_IN,
  "miko:forges:sign-in-browser": SIGN_IN,
  "miko:forges:sign-in-key": SIGN_IN,
  "miko:forges:sign-in-cli": SIGN_IN,
  "miko:forges:cancel": SIGN_IN,
  "miko:forges:sign-out": SIGN_IN,
  "miko:quota:refresh": HOME_ASKS,
  "miko:quota:opened": NOTED,
  "miko:browser:sign-ins:add-login": NEEDS_CONFIRMING,
  "miko:browser:sign-ins:automatic": SAVED_VIEW,
  "miko:browser:sign-ins:remove": SAVED_VIEW,
  "miko:browser:sign-ins:remove-all": working(
    "It signs out of websites the list does not hold too, so only its answer says it is done",
  ),
  "miko:browser:private-sites:add": SAVED_VIEW,
  "miko:browser:private-sites:remove": SAVED_VIEW,

  // Integrations
  "miko:integrations:configure": SAVED_VIEW,
  "miko:integrations:rule": SAVED_VIEW,
  "miko:integrations:rules": HOME_ASKS,
  "miko:integrations:group-rule": SAVED_VIEW,
  "miko:integrations:forget-place": SAVED_VIEW,
  "miko:integrations:remove": SAVED_VIEW,
  "miko:integrations:other-account": SAVED_VIEW,
  "miko:integrations:discord": SAVED_VIEW,
  "miko:integrations:cloud": SAVED_VIEW,
  "miko:integrations:check": HOME_ASKS,
  "miko:integrations:secret": CHECKED_FIRST,
  "miko:integrations:client": CHECKED_FIRST,
  "miko:integrations:forget-client": working(
    "Only the first mate's computer can remove the file and its secret, and it refuses while Secrets is locked",
  ),
  "miko:integrations:add": CHECKED_FIRST,
  "miko:integrations:clickup:connect": CHECKED_FIRST,
  "miko:integrations:onepassword:connect": CHECKED_FIRST,
  "miko:integrations:eboekhouden:connect": CHECKED_FIRST,
  "miko:integrations:bank:prepare": HOME_ASKS,
  "miko:integrations:bank:app": CHECKED_FIRST,
  "miko:integrations:bank:link-start": SIGN_IN,
  "miko:integrations:bank:link-finish": SIGN_IN,
  "miko:integrations:bank:link-cancel": SIGN_IN,
  "miko:integrations:inbox-link": HOME_ASKS,
  "miko:integrations:sign-in": SIGN_IN,
  "miko:integrations:sign-in-again": SIGN_IN,
  "miko:integrations:sign-in-page": SIGN_IN,
  "miko:integrations:sign-in-return": SIGN_IN,
  "miko:integrations:sign-in-cancel": nothing(
    "The window has already closed the wait it ends, and another sign-in can start",
  ),

  // Intelligence: the models, their choices and the services beside them
  "miko:settings:firstmate-account:set": SAVED_VIEW,
  "miko:settings:firstmate-model:set": SAVED_VIEW,
  "miko:settings:routing:set": SAVED_VIEW,
  "miko:settings:local-orchestrator:set": SAVED_VIEW,
  "miko:models:slots:set": SAVED_VIEW,
  "miko:models:speed:set": SAVED_VIEW,
  "miko:models:reasoning:set": SAVED_VIEW,
  "miko:models:reasoning:persistent:set": SAVED_VIEW,
  "miko:models:slots:reset": working(
    "Which models a fresh start lists is the first mate's computer's to say",
  ),
  "miko:models:check": HOME_ASKS,
  "miko:settings:decisions:set": SAVED_VIEW,
  "miko:decisions:key:set": CHECKED_FIRST,
  "miko:decisions:key:remove": SAVED_VIEW,
  "miko:decisions:use:set": SAVED_VIEW,
  "miko:settings:web-search:set": SAVED_VIEW,
  "miko:settings:web-search:remove": SAVED_VIEW,
  "miko:settings:web-search:add": CHECKED_FIRST,
  "miko:settings:image-generation:set": SAVED_VIEW,
  "miko:settings:video-generation:set": SAVED_VIEW,
  "miko:settings:live-voice:set": SAVED_VIEW,
  "miko:settings:live-voice:style": SAVED_VIEW,
  "miko:live-voice:key:remove": SAVED_VIEW,
  "miko:live-voice:key:set": CHECKED_FIRST,
  "miko:live-voice:openai-key:remove": SAVED_VIEW,
  "miko:live-voice:openai-key:set": CHECKED_FIRST,
  "miko:live-voice:sample": HOME_ASKS,
  "miko:settings:cost-limit:set": SAVED_VIEW,
  "miko:settings:personal-resources:set": SAVED_VIEW,
  "miko:settings:summary-point:set": SAVED_VIEW,
  "miko:settings:usage-connection:remove": SAVED_VIEW,
  "miko:settings:usage-connection:save": CHECKED_FIRST,

  // General, and what is kept
  "miko:settings:notifications:set": SAVED_VIEW,
  "miko:settings:sharing:set": SAVED_VIEW,
  "miko:settings:sharing:ask": SAVED_VIEW,
  "miko:settings:sharing:viewed": NOTED,
  "miko:settings:sharing:phone": PHONE,
  "miko:settings:sharing:report": PHONE,
  "miko:home-update:install": HOME_ASKS,
  "miko:home-update:later": HOME_ASKS,
  "miko:retention:kept-files:set": SAVED_VIEW,
  "miko:retention:kept-files:remove": SAVED_VIEW,
  "miko:retention:set-aside:remove": SAVED_VIEW,
  "miko:retention:purge": HOME_ASKS,
  "miko:retention:delete-outside": HOME_ASKS,
  "miko:home-reset:start": nothing(
    "It is asked in the app's own dialog, outside the page, and the app restarts",
  ),
  "miko:settings:own-list:remove": nothing(
    "The look is this window's own copy, which it has already changed (src/renderer/src/app/appearance.ts)",
  ),
  "miko:settings:own-list:join": APP_ITSELF,
  "miko:settings:crew-grouping:set": CREW,
  "miko:star:opened": NOTED,
  "miko:app:first-run:crew-word": NOTED,

  // Runbooks, panels, hooks and what the crew may do
  "miko:settings:runbooks:set": SAVED_VIEW,
  "miko:settings:runbooks:remove": SAVED_VIEW,
  "miko:settings:runbooks:apply": HOME_ASKS,
  "miko:settings:runbooks:copy": CREW,
  "miko:settings:added:turn-on": SAVED_VIEW,
  "miko:settings:added:update": HOME_ASKS,
  "miko:settings:crew-actions:set": SAVED_VIEW,
  "miko:settings:hooks:change": SAVED_VIEW,
  "miko:settings:share": HOME_ASKS,
  "miko:settings:listings:add": HOME_ASKS,
  "miko:settings:listings:link": working(
    "Keep to myself and a match are answered with which copy is ahead, which takes both copies' files to say",
  ),
  "miko:settings:project-panels:set": SAVED_VIEW,
  "miko:settings:project-panels:apply": HOME_ASKS,
  "miko:settings:added-panels:remove": SAVED_VIEW,
  "miko:knowledge:direction:set": CREW,

  // Secrets
  "miko:secrets:action": NEEDS_CONFIRMING,
  "miko:secrets:entry": NEEDS_CONFIRMING,
  "miko:secrets:keep": NEEDS_CONFIRMING,
  "miko:secrets:bring": NEEDS_CONFIRMING,
  "miko:secrets:link": NEEDS_CONFIRMING,
  "miko:secrets:enroll": APP_ITSELF,
  "miko:secrets:enroll-confirm": APP_ITSELF,
  "miko:secrets:paired-copy": APP_ITSELF,
  "miko:secrets:decide": nothing("It is answered in the computer's own prompt, outside the page"),

  // Automation
  "miko:automation:save": SAVED_VIEW,
  "miko:automation:labels": HOME_ASKS,
  "miko:automation:state": SAVED_VIEW,
  "miko:automation:pause-all": SAVED_VIEW,
  "miko:automation:delete": SAVED_VIEW,
  "miko:automation:kept-forget": SAVED_VIEW,
  "miko:automation:apply": HOME_ASKS,
  "miko:automation:notes-save": HOME_ASKS,
  "miko:automation:kept-check": HOME_ASKS,
  "miko:automation:kept-remove": HOME_ASKS,
} as const satisfies { [C in ViewInvokeChannel]?: PressClass<C> };
