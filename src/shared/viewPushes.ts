import type { PushChannel } from "./ipc";

/**
 * The pushes a view shows, with what its Settings follow: a sign-in's steps, the sign-ins where
 * projects live, integrations, Diagnostics, the Private sites a card's links follow, and computers
 * and phones with their sign-ins (`DEVICES_FROM_A_VIEW`); the rest are the other Mac's own.
 */
export const VIEW_PUSHES: ReadonlySet<PushChannel> = new Set<PushChannel>([
  "miko:event",
  "miko:firstmate:turn",
  "miko:cards",
  "miko:cards:thread",
  "miko:quota",
  "miko:models:changed",
  "miko:tasks",
  "miko:tasks:delta",
  "miko:auth:prompt",
  "miko:auth:notice",
  "miko:forges",
  "miko:integrations",
  "miko:sharing",
  // Every device that controls the first mate shows a call that is on, and can end it.
  "miko:call:now",
  // Settings -> Sharing lists the first mate's card links.
  "miko:card-links",
  "miko:browser:private-sites",
  // A shared card's corner counts the votes and notes from its link.
  "miko:card-link-input",
  "miko:devices",
  // Settings -> Devices' paired browsers (docs/browser-door.md).
  "miko:browsers",
  "miko:devices:addresses",
  "miko:home-move:progress",
  "miko:standby:views",
  "miko:devices:tailscale",
  // The first mate's computer's administrator policy, for Settings' rows Set by your organization.
  "miko:policy",
  "miko:devices:tailscale:devices",
  "miko:devices:nearby",
  "miko:devices:sign-ins",
  "miko:devices:sign-in",
  "miko:computers:presence",
  "miko:computers:resources",
  // Settings -> Secrets follows the first mate's Secrets (`secrets-from-a-view`); the push carries no secret.
  "miko:secrets:changed",
  // Settings' rows of added panels and runbooks follow what the first mate's computer read of the public list.
  "miko:settings:added:changed",
  // The captain's panels, drawn here from the first mate's own files.
  "miko:plugins:personal",
  "miko:plugins:db",
  // A change a card's press started is made, but the first mate's disk did not confirm its save.
  "miko:save:unconfirmed",
]);
