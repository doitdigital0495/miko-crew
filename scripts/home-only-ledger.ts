import type { Reason } from "./second-copies.ts";

export const PARTS = [
  "prompts-reach-you",
] as const;

type Entry = { count: number } & (
  | { kind: "window" | "tool" }
  | { kind: "opens"; part: (typeof PARTS)[number] }
  | { kind: Reason; why: string }
);
export type Ledger = Record<string, Entry[]>;

const windowOnly: Entry[] = [{ count: 1, kind: "window" }];
const tool: Entry[] = [{ count: 1, kind: "tool" }];
const observe: Entry[] = [
  { count: 1, kind: "owns", why: "Observe transcripts stay on the computer that made them." },
];
const policy: Entry[] = [
  {
    count: 1,
    kind: "owns",
    why: "The organization's policy requires the person on the computer running the command.",
  },
];
const olderHandover: Entry[] = [
  {
    count: 1,
    kind: "older",
    why: "A pairing without move-from-a-view still needs the original window for moves, copies and choosing one first mate.",
  },
];

export const LEDGER: Ledger = {
  // Held in Miko Crew at the first mate's own computer (`HELD_CONTRACT_CHANGES`, docs/fork-brand.md).
  "miko:plugins:off-panels": [
    {
      count: 1,
      kind: "captain",
      why: "Miko Crew holds `home-settings`: it offered this to no paired view, and opening it to one is the captain's choice (docs/view.md).",
    },
  ],
  "miko:settings:panels:set": [
    {
      count: 1,
      kind: "captain",
      why: "Miko Crew holds `home-settings`: it offered this to no paired view, and opening it to one is the captain's choice (docs/view.md).",
    },
  ],
  "miko:home-login:set": [
    {
      count: 1,
      kind: "captain",
      why: "Miko Crew holds `home-settings`: it offered this to no paired view, and opening it to one is the captain's choice (docs/view.md).",
    },
  ],
  "miko:home-update:check": [
    {
      count: 1,
      kind: "captain",
      why: "Miko Crew holds `home-update-check`: it offered this to no paired view, and opening it to one is the captain's choice (docs/view.md).",
    },
  ],
  "miko:home-update:channel": [
    {
      count: 1,
      kind: "captain",
      why: "Miko Crew holds `home-update-check`: it offered this to no paired view, and opening it to one is the captain's choice (docs/view.md).",
    },
  ],
  "miko:admin-step:home": [
    {
      count: 1,
      kind: "captain",
      why: "Miko Crew holds `admin-steps`: no other window runs an administrator step on the first mate's computer until the captain says so (docs/required-actions.md).",
    },
  ],
  "miko:auth:install-client": [
    {
      count: 1,
      kind: "captain",
      why: "Miko Crew offered installing a sign-in client to no paired view, and opening it to one is the captain's choice (docs/subscriptions-tab.md).",
    },
  ],
  "miko:observe:enabled": observe,
  "miko:observe:sessions": observe,
  "miko:observe:detail": observe,
  "miko:observe:live": observe,
  "miko:devices:home-at": windowOnly,
  "miko:devices:home-at-cancel": windowOnly,
  "miko:standby:saved-addresses": windowOnly,
  "miko:devices:link-at": windowOnly,
  "miko:own-window:here": windowOnly,
  "miko:own-window:unsent-words": windowOnly,
  "miko:own-window:answer": windowOnly,
  "miko:own-window:focused": windowOnly,
  "miko:own-window:secret-copy": windowOnly,
  // Each desktop answers these through its own shell, never the other computer's core.
  "miko:settings:dictation:get": windowOnly,
  "miko:settings:dictation:set": windowOnly,
  "miko:voice:status": windowOnly,
  "miko:voice:ensure-model": windowOnly,
  "miko:voice:primed": windowOnly,
  "miko:settings:keys:get": windowOnly,
  "miko:settings:keys:set": windowOnly,
  "miko:runbooks:folder": windowOnly,
  "miko:update:hold": windowOnly,
  "miko:local-yes:get": policy,
  "miko:local-yes:answer": policy,
  "miko:local-yes:end": policy,
  "miko:secrets:rehearse": tool,
  "miko:settings:show": tool,
  "miko:settings:own-list:set": windowOnly,
  "miko:settings:appearance:set": windowOnly,
  "miko:settings:layout:set": windowOnly,
  "miko:accounts:allowance-reader-offers": tool,
  "miko:accounts:allowance-reader-offer": tool,
  "miko:spent-starts": tool,
  "miko:spent-starts:answer": tool,
  "miko:repos:offer-folder": windowOnly,
  "miko:tasks:show": tool,
  "miko:update:status": windowOnly,
  "miko:update:check": windowOnly,
  "miko:update:channel": windowOnly,
  "miko:update:open-release": windowOnly,
  "miko:update:install": windowOnly,
  "miko:update:password-free-off": windowOnly,
  "miko:update:later": windowOnly,
  "miko:release-notes:list": windowOnly,
  "miko:release-notes:show": windowOnly,
  "miko:presence:get": windowOnly,
  "miko:presence:set": windowOnly,
  "miko:app:reset-prepare": windowOnly,

  "arrival:home-move": olderHandover,
  "arrival:keep-home": olderHandover,
  "arrival:secrets-page": [
    {
      count: 1,
      kind: "older",
      why: "A pairing without secrets-from-a-view cannot open a Secrets page from this window.",
    },
  ],

  "settings/DevicesTabView.tsx": [
    ...olderHandover,
    { count: 7, kind: "window" },
  ],
  // The localhost link names the computer the browser runs on, so only a window on the first mate's own computer shows it.
  "settings/BrowsersSection.tsx": [{ count: 3, kind: "window" }],
  "settings/ownComputerNames.ts": [{ count: 2, kind: "window" }],
};
