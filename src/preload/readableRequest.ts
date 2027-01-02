import { COMPUTER, HOME } from "@shared/deviceNames";
import * as m from "@shared/i18n/messages.generated";
import { ZodError } from "zod";

const SIGN_IN_FALLBACK = "Could not sign in to this account. Please try again.";
// The binding's own words already say why the sign-in did not finish.
const INTEGRATION_SIGN_IN = {
  fallback: "Could not sign in. Please try again.",
  prefix: "",
} as const;

const APPEARANCE_SAVE = {
  fallback: "Could not save this setting. Please try again.",
  prefix: "Could not save this setting: ",
} as const;

// A card's Save all and a task's Files tab Save all fail in the same words.
const SAVE_FILES = {
  fallback: "Could not save these files. Please try again.",
  prefix: "",
} as const;

const CARD_PRESS = { fallback: m.projectFilesApplyFailed(), prefix: "" } as const;

const PROJECT_CHANGE = {
  fallback: "Could not save this project change. Please try again.",
  prefix: "",
} as const;

const UPDATE_CHANNEL = {
  fallback: "Could not save the update channel. Please try again.",
  prefix: "",
} as const;

const REASONING_SAVE = {
  fallback: "Could not save reasoning. Please try again.",
  prefix: "",
} as const;

const SETTING_SAVE = { fallback: m.settingsSaveFailed(), prefix: "" } as const;

// Only requests whose caught rejection is shown directly to the captain.
// Other channels retain their existing error contract.
export const REQUEST_COPY = {
  "miko:update:channel": UPDATE_CHANNEL,
  // The first mate's computer's channel, changed from a window that controls it.
  "miko:home-update:channel": UPDATE_CHANNEL,
  "miko:models:speed:set": { fallback: "Could not save crew speed. Please try again.", prefix: "" },
  "miko:models:reasoning:set": REASONING_SAVE,
  // Persistent is a reasoning choice too, saved on its own channel.
  "miko:models:reasoning:persistent:set": REASONING_SAVE,
  "miko:automation:save": {
    fallback: "Could not save this automation. Please try again.",
    prefix: "",
  },
  "miko:automation:notes-save": {
    fallback: "Could not save these notes. Please try again.",
    prefix: "",
  },
  "miko:automation:labels": { fallback: m.settingsAutomationLabelsSaveFailed(), prefix: "" },
  "miko:automation:apply": { fallback: m.projectFilesApplyFailed(), prefix: "" },
  "miko:automation:state": {
    fallback: "Could not change this automation. Please try again.",
    prefix: "",
  },
  "miko:repos:remove": { fallback: "Could not remove this project. Please try again.", prefix: "" },
  "miko:repos:move": { fallback: "Could not move this repository. Please try again.", prefix: "" },
  "miko:repos:configure": PROJECT_CHANGE,
  "miko:repos:batch-name-files": PROJECT_CHANGE,
  "miko:repos:apply-file-settings": { fallback: m.projectFilesApplyFailed(), prefix: "" },
  "miko:repos:batch-answer": {
    fallback: "Could not answer this held batch. Please try again.",
    prefix: "Could not answer this held batch: ",
  },
  "miko:repos:setup": { fallback: "Could not add this project. Please try again.", prefix: "" },
  "miko:projects:rename": PROJECT_CHANGE,
  "miko:projects:tags": PROJECT_CHANGE,
  "miko:forges:projects-listed": {
    fallback: "Could not read your repos. Please try again.",
    prefix: "",
  },
  // A computer's row shows its refused sign-out itself, such as a computer out of reach.
  "miko:forges:sign-out": { fallback: m.settingsForgeSignOutFailed(), prefix: "" },
  "miko:forges:sign-in": INTEGRATION_SIGN_IN,
  "miko:accounts:custom:review": {
    fallback: "Could not review this server address. Please try again.",
    prefix: "Could not review this server address: ",
  },
  // Fetch from server and Save show the refusal itself, such as a computer out of reach.
  "miko:accounts:custom:address": { fallback: m.accountsCustomApiFetchFailed(), prefix: "" },
  "miko:accounts:custom:connect": {
    fallback: "Could not reach this server. Please try again.",
    prefix: "Could not reach this server: ",
  },
  "miko:accounts:custom:prepare": {
    fallback: "Could not prepare this connection.",
    prefix: "Could not prepare this connection: ",
  },
  "miko:accounts:custom:check": {
    fallback: "Could not check this model.",
    prefix: "Could not check this model: ",
  },
  "miko:accounts:custom:discover": {
    fallback: "Could not read this server's model list. You can enter models manually.",
    prefix: "Could not read this server's model list: ",
  },
  "miko:accounts:custom:save": {
    fallback: "Could not save this connection.",
    prefix: "Could not save this connection: ",
  },
  "miko:accounts:custom:recheck": {
    fallback: "Could not check this connection. Please try again.",
    prefix: "Could not check this connection: ",
  },
  "miko:cards:act": { fallback: "Could not use this choice. Please try again.", prefix: "" },
  // A refused press shows the first mate's computer's own words on the card it returns.
  "miko:cards:minimize": CARD_PRESS,
  "miko:cards:close": CARD_PRESS,
  "miko:cards:note-done": CARD_PRESS,
  "miko:cards:reply": { fallback: "Could not send this reply. Please try again.", prefix: "" },
  // The Crewmate tab words a failure with no reason itself, in the window's language.
  "miko:task:steer": { fallback: "", prefix: "" },
  // The task browser's address field words a failure with no reason itself.
  "miko:browser:input": { fallback: "", prefix: "" },
  // Check for new models words a failure with no reason itself, under its row.
  "miko:models:check": { fallback: "", prefix: "" },
  "miko:cards:save-file": { fallback: "Could not save this file. Please try again.", prefix: "" },
  "miko:cards:save-files": SAVE_FILES,
  "miko:cards:save-task-files": SAVE_FILES,
  "miko:quota:refresh": {
    fallback: "Could not refresh your plan's allowance. Please try again.",
    prefix: "Could not refresh your plan's allowance: ",
  },
  "miko:models:slots": {
    fallback: "Could not load models. Please try again.",
    prefix: "Could not load models: ",
  },
  "miko:accounts:add": {
    fallback: "Could not add this account. Please try again.",
    prefix: "Could not add this account: ",
  },
  "miko:accounts:sign-in": {
    fallback: SIGN_IN_FALLBACK,
    prefix: "Could not sign in to this account: ",
  },
  // Every refusal of a saved reset is already a whole sentence in the
  // person's language; only an empty one falls back to the sign-in's words.
  "miko:accounts:use-saved-reset": { fallback: SIGN_IN_FALLBACK, prefix: "" },
  "miko:accounts:use-saved-resets": { fallback: SIGN_IN_FALLBACK, prefix: "" },
  "miko:settings:routing:set": {
    fallback: "Could not save routing. Please try again.",
    prefix: "Could not save routing: ",
  },
  "miko:settings:firstmate-account:set": {
    fallback: "Could not change Firstmate's account. Please try again.",
    prefix: "Could not change Firstmate's account: ",
  },
  "miko:devices:invite": { fallback: "Could not make a link. Please try again.", prefix: "" },
  "miko:devices:remove": {
    fallback: "Could not remove this device. Please try again.",
    prefix: "",
  },
  "miko:devices:rename": { fallback: m.settingsSaveFailed(), prefix: "" },
  "miko:devices:set-hours": { fallback: m.settingsSaveFailed(), prefix: "" },
  "miko:devices:add": {
    fallback: `Could not add this ${COMPUTER.one}. Please try again.`,
    prefix: "",
  },
  "miko:devices:try-again": { fallback: "Could not try again. Please try again.", prefix: "" },
  "miko:devices:change-address": {
    fallback: `Could not change where this ${COMPUTER.one} is reached. Please try again.`,
    prefix: "",
  },
  "miko:devices:update": {
    fallback: `Could not update Firstmate on this ${COMPUTER.one}. Please try again.`,
    prefix: "",
  },
  "miko:devices:runs-on": {
    fallback: "Could not change where this project runs. Please try again.",
    prefix: "",
  },
  "miko:devices:added-address:remove": {
    fallback: m.settingsDevicesAddedRemoveFailed(),
    prefix: "",
  },
  "miko:devices:reach-at": { fallback: m.settingsControllingReachFailed(), prefix: "" },
  "miko:devices:address:set": {
    fallback: `Could not change where devices find ${HOME.the}. Please try again.`,
    prefix: "",
  },
  "miko:repos:folder:set": {
    fallback: "Could not change where new projects go. Please try again.",
    prefix: "",
  },
  "miko:settings:firstmate-model:set": {
    fallback: "Could not change Firstmate's model. Please try again.",
    prefix: "Could not change Firstmate's model: ",
  },
  "miko:settings:appearance:set": APPEARANCE_SAVE,
  // Remove in Settings saves the look the same way.
  "miko:settings:own-list:remove": APPEARANCE_SAVE,
  "miko:settings:panels:set": {
    fallback: "Could not change your panels. Please try again.",
    prefix: "Could not change your panels: ",
  },
  "miko:settings:sharing:set": {
    fallback: "Could not change sharing. Please try again.",
    prefix: "Could not change sharing: ",
  },
  "miko:settings:sharing:viewed": {
    fallback: "Could not save your answer. Please try again.",
    prefix: "Could not save your answer: ",
  },
  "miko:settings:sharing:ask": {
    fallback: "Could not save your answer. Please try again.",
    prefix: "Could not save your answer: ",
  },
  "miko:accounts:list": {
    fallback: "Could not read your accounts. Please try again.",
    prefix: "Could not read your accounts: ",
  },
  "miko:accounts:rename": {
    fallback: "Could not rename this account. Please try again.",
    prefix: "Could not rename this account: ",
  },
  "miko:accounts:pin": {
    fallback: "Could not change which account crew work prefers. Please try again.",
    prefix: "Could not change which account crew work prefers: ",
  },
  "miko:accounts:keep-going": {
    fallback: "Could not change whether this account keeps going on credits. Please try again.",
    prefix: "Could not change whether this account keeps going on credits: ",
  },
  "miko:accounts:allowance-reader": { fallback: m.settingsSaveFailed(), prefix: "" },
  "miko:accounts:allowance-reader-check": { fallback: m.settingsSaveFailed(), prefix: "" },
  "miko:accounts:budget": { fallback: m.settingsSaveFailed(), prefix: "" },
  "miko:accounts:try-again": { fallback: m.settingsSaveFailed(), prefix: "" },
  "miko:accounts:use-on": { fallback: m.settingsSaveFailed(), prefix: "" },
  "miko:accounts:set-enabled": {
    fallback: "Could not pause or resume this account. Please try again.",
    prefix: "Could not pause or resume this account: ",
  },
  "miko:accounts:remove": {
    fallback: "Could not disconnect this account. Please try again.",
    prefix: "Could not disconnect this account: ",
  },
  "miko:settings:dictation:set": {
    fallback: "Could not save dictation. Please try again.",
    prefix: "Could not save dictation: ",
  },
  "miko:settings:runbooks:set": {
    fallback: "Could not save this runbook. Please try again.",
    prefix: "",
  },
  "miko:settings:runbooks:apply": { fallback: m.projectFilesApplyFailed(), prefix: "" },
  "miko:settings:project-panels:set": { fallback: m.settingsSaveFailed(), prefix: "" },
  "miko:settings:project-panels:apply": { fallback: m.projectFilesApplyFailed(), prefix: "" },
  "miko:settings:share": { fallback: m.listingShareFailed(), prefix: "" },
  "miko:settings:runbooks:remove": { fallback: m.settingsSaveFailed(), prefix: "" },
  "miko:settings:added-panels:remove": { fallback: m.settingsSaveFailed(), prefix: "" },
  "miko:settings:added:update": { fallback: m.settingsSaveFailed(), prefix: "" },
  "miko:settings:added:turn-on": { fallback: m.settingsSaveFailed(), prefix: "" },
  "miko:settings:personal-resources:set": {
    fallback: "Could not save your instructions and skills setting. Please try again.",
    prefix: "",
  },
  "miko:settings:cost-limit:set": {
    fallback: "Could not save the cost limit. Please try again.",
    prefix: "",
  },
  "miko:settings:notifications:set": {
    fallback: "Could not save notifications. Please try again.",
    prefix: "Could not save notifications: ",
  },
  "miko:presence:set": {
    fallback: "Could not save start-at-login and dock settings. Please try again.",
    prefix: "Could not save start-at-login and dock settings: ",
  },
  "miko:models:slots:set": {
    fallback: "Could not save model slots. Please try again.",
    prefix: "Could not save model slots: ",
  },
  "miko:models:slots:reset": {
    fallback: "Could not reset model slots. Please try again.",
    prefix: "Could not reset model slots: ",
  },
  "miko:settings:decisions:set": {
    fallback: "Could not save the decision model. Please try again.",
    prefix: "Could not save the decision model: ",
  },
  "miko:decisions:key:set": {
    fallback: "Could not save the decision model key. Please try again.",
    prefix: "Could not save the decision model key: ",
  },
  "miko:decisions:key:remove": {
    fallback: "Could not remove the decision model key. Please try again.",
    prefix: "Could not remove the decision model key: ",
  },
  "miko:decisions:use:set": {
    fallback: "Could not switch the decision model use. Please try again.",
    prefix: "Could not switch the decision model use: ",
  },
  "miko:retention:purge": {
    fallback: "Purge did not complete. Please try again.",
    prefix: "Purge did not complete: ",
  },
  "miko:retention:delete-outside": {
    fallback: "Could not delete it. Please try again.",
    prefix: "Could not delete it: ",
  },
  "miko:retention:kept-files:set": { fallback: m.settingsSaveFailed(), prefix: "" },
  "miko:retention:kept-files:remove": { fallback: m.settingsSaveFailed(), prefix: "" },
  "miko:retention:set-aside:remove": { fallback: m.settingsGeneralSetAsideFailed(), prefix: "" },
  // Stop shows why it asked nothing, in the first mate's language.
  "miko:app:stop-command": { fallback: m.settingsCommandStopFailed(), prefix: "" },
  "miko:app:open-kept-files": { fallback: m.settingsRunbooksOpenFailed(), prefix: "" },
  "miko:keyboard:save": {
    fallback: "Could not save these keys. Please try again.",
    prefix: "Could not save these keys: ",
  },
  // The binding's own words already say why the server could not connect.
  "miko:integrations:add": { fallback: "Could not add this server. Please try again.", prefix: "" },
  "miko:integrations:eboekhouden:connect": {
    fallback: m.integrationsEboekhoudenErrorUnreachable(),
    prefix: "",
  },
  "miko:integrations:configure": { fallback: m.settingsSaveFailed(), prefix: "" },
  "miko:integrations:sign-in": INTEGRATION_SIGN_IN,
  "miko:integrations:other-account": INTEGRATION_SIGN_IN,
  "miko:integrations:sign-in-again": INTEGRATION_SIGN_IN,
  "miko:integrations:discord": INTEGRATION_SIGN_IN,
  "miko:integrations:cloud": INTEGRATION_SIGN_IN,
  // Settings shows why each of these was not made beside its control.
  "miko:settings:local-orchestrator:set": {
    fallback: m.settingsLocalSeatSaveFailed(),
    prefix: "",
  },
  "miko:settings:usage-connection:remove": {
    fallback: m.settingsUsageConnectionFailed(),
    prefix: "",
  },
  "miko:devices:keep": { fallback: m.settingsDevicesKeepFailed(), prefix: "" },
  "miko:devices:carry-on": { fallback: m.settingsDevicesCarryFailed(), prefix: "" },
  "miko:devices:fix-work": { fallback: m.settingsDevicesTryAgainFailed(), prefix: "" },
  "miko:devices:update-app": { fallback: m.settingsDevicesTryAgainFailed(), prefix: "" },
  "miko:devices:update-later": { fallback: m.devicesUpdateLaterFailed(), prefix: "" },
  "miko:devices:restart": SETTING_SAVE,
  "miko:devices:tailscale:set": SETTING_SAVE,
  "miko:devices:tailscale:logout": SETTING_SAVE,
  "miko:home-update:install": { fallback: m.settingsDevicesUpdateFailed(), prefix: "" },
  "miko:home-update:later": { fallback: m.devicesUpdateLaterFailed(), prefix: "" },
  "miko:projects:tag-check": SETTING_SAVE,
  "miko:app:reset": SETTING_SAVE,
  "miko:browser:sign-ins:add-login": SETTING_SAVE,
  "miko:browser:sign-ins:automatic": SETTING_SAVE,
  "miko:browser:sign-ins:remove": SETTING_SAVE,
  "miko:browser:sign-ins:remove-all": SETTING_SAVE,
  "miko:devices:set-ability": SETTING_SAVE,
  "miko:devices:set-scheduler": SETTING_SAVE,
  "miko:standby:name": SETTING_SAVE,
  "miko:settings:live-voice:set": SETTING_SAVE,
  "miko:settings:live-voice:style": SETTING_SAVE,
  "miko:live-voice:key:remove": SETTING_SAVE,
  "miko:live-voice:openai-key:remove": SETTING_SAVE,
  "miko:settings:hooks:change": SETTING_SAVE,
  "miko:settings:crew-actions:set": SETTING_SAVE,
  "miko:automation:kept-check": SETTING_SAVE,
  "miko:automation:kept-remove": SETTING_SAVE,
  "miko:automation:kept-forget": SETTING_SAVE,
  "miko:integrations:rule": SETTING_SAVE,
  "miko:integrations:group-rule": SETTING_SAVE,
  "miko:integrations:forget-place": SETTING_SAVE,
  "miko:integrations:remove": SETTING_SAVE,
  "miko:integrations:check": SETTING_SAVE,
  "miko:integrations:secret": SETTING_SAVE,
  "miko:integrations:sign-in-return": INTEGRATION_SIGN_IN,
  "miko:integrations:inbox-link": SETTING_SAVE,
  "miko:integrations:sign-in-page": SETTING_SAVE,
  "miko:integrations:sign-in-cancel": SETTING_SAVE,
} as const;

type ReadableRequestChannel = keyof typeof REQUEST_COPY;

/**
 * Electron wraps a rejected invoke in its remote method name and the thrown
 * error's class. That syntax belongs to the transport, not the explanation.
 * Keep the reason, without teaching the shell to parse transport messages.
 * Settings failures also name the operation that failed.
 * Unknown/empty failures get a readable fallback rather than an object dump.
 */
export async function readableRequest<T>(
  channel: ReadableRequestChannel,
  invoke: () => Promise<T>,
): Promise<T> {
  try {
    return await invoke();
  } catch (caught) {
    let message = caught instanceof Error ? caught.message.trim() : "";
    const wrapper = `Error invoking remote method '${channel}': `;
    if (message.startsWith(wrapper)) {
      message = message.slice(wrapper.length);
      // Contract failures are diagnostic data, not a refusal explanation.
      if (message.startsWith("ZodError:")) message = "";
      // An Error with no message crosses Electron as just its class name,
      // without a colon. It is still decoration, not a useful reason.
      else message = message.replace(/^(?:Error|[A-Za-z]+Error)(?::(?:\s+|$)|$)/, "").trim();
    }
    if (caught instanceof ZodError) message = "";
    // A different or incomplete transport wrapper is not a refusal reason.
    if (
      !message ||
      message === "[object Object]" ||
      message === "null" ||
      message === "undefined" ||
      message.startsWith("Error invoking remote method") ||
      message.startsWith("No handler registered for '")
    ) {
      throw new Error(REQUEST_COPY[channel].fallback);
    }
    throw new Error(REQUEST_COPY[channel].prefix + message);
  }
}
