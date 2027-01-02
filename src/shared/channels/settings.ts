import { z } from "zod";
import { addedPanelViewSchema, addedUpdateAnswerSchema } from "../addedItems";
import { approvalModeSchema, crewActionsViewSchema } from "../approvalMode";
import { claudeCrewModeSchema } from "../claudeCrewMode";
import { appCostLimitViewSchema, costLimitSchema } from "../costLimit";
import { dictationSettingsSchema } from "../dictation";
import { hookFileTextSchema, hooksChangeSchema, hooksViewSchema } from "../hooks";
import { imageGenerationRowSchema, imageGenerationViewSchema } from "../imageGeneration";
import { mineItemSchema, shareRequestSchema, shareStartSchema } from "../listingShare";
import {
  listedAddAnswerSchema,
  listedAskSchema,
  listedFoundSchema,
  listedLookSchema,
  listedPictureAnswerSchema,
  listedPictureAskSchema,
  listingsViewSchema,
} from "../listings";
import { managedPolicySchema } from "../managedPolicy";
import {
  outputReportAnswerSchema,
  outputReportPreviewSchema,
  outputReportRequestSchema,
  outputReportTargetSchema,
} from "../outputReport";
import { workedOwnThemeSchema } from "../ownColorThemes";
import {
  ownListChangeSchema,
  ownListJoinedSchema,
  ownListRemovalSchema,
  ownListSchema,
} from "../ownList";
import { panelSettingNamesSchema } from "../panelSettingNames";
import {
  appearanceSchema,
  crewGroupingSchema,
  layoutMoveSchema,
  layoutSchema,
  personalPanelsSchema,
  shellPreferencesSchema,
} from "../preferences";
import { projectPanelViewSchema } from "../projectPanels";
import { runbookViewSchema } from "../runbooks";
import { settingsShowSchema } from "../settingsShow";
import { copiesViewSchema, copyChangeAnswerSchema, copyChangeRequestSchema } from "../sharedCopies";
import {
  phoneDiagnosticSchema,
  sharingAskAnswerSchema,
  sharingChannelSchema,
  sharingPreviewSchema,
  sharingViewSchema,
} from "../sharing";
import { summaryPointSchema, summaryPointViewSchema } from "../summaryPoint";
import { tagCheckChangeSchema, tagCheckReadSchema, tagCheckViewSchema } from "../tagCheck";
import { tagSuggestionRequestSchema, tagSuggestionResultSchema } from "../tagSuggestion";
import { projectTagChangeResultSchema, projectTagChangeSchema } from "../tags";
import { projectViewSchema } from "../tasks";
import {
  usageConnectionSavedSchema,
  usageConnectionSaveSchema,
  usageConnectionViewSchema,
} from "../usageConnection";
import { videoGenerationChoiceSchema, videoGenerationViewSchema } from "../videoGeneration";
import {
  searchServiceSchema,
  webSearchAddedSchema,
  webSearchRowSchema,
  webSearchViewSchema,
} from "../webSearch";
import { type ChannelDeclaration, okSchema } from "./common";
import { runbookFolderRequestSchema } from "./ownWindow";

/** Projects and the window's settings: look, layout, panels, sharing, dictation, runbooks and notifications. */
export const settingsChannels = {
  // The first mate's computer's administrator policy, for Settings' rows Set
  // by your organization (docs/managed-policy.md); `miko:policy` pushes each change.
  "miko:policy:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: managedPolicySchema,
  },
  // How a Claude Code policy on the first mate's computer sets the mode
  // Claude runs in, read when Settings opens (docs/harness-policies.md);
  // null when that computer's Claude settings cannot be read.
  "miko:claude-policy:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: claudeCrewModeSchema.nullable(),
  },
  "miko:projects:list": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: z.array(projectViewSchema),
  },
  // A project of several repositories takes a name of its own (INF-4220,
  // `project-repositories-settings.md`); a project of one is named with its
  // repository through `miko:repos:configure`.
  "miko:projects:rename": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string().min(1), z.string().trim().min(1)]),
    response: z.object({ id: z.string(), name: z.string(), was: z.string() }),
  },
  // A project's own tags (docs/task-tags.md, `project-tags.md`): add one,
  // edit its name or description, or remove it from every task. Settings
  // and the first mate's `project-tags` line share it; a refusal throws
  // its words, and nothing is written.
  "miko:projects:tags": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([projectTagChangeSchema]),
    response: projectTagChangeResultSchema,
  },
  // Suggest tags (docs/task-tags.md, "Suggesting tags", `suggest-tags.md`):
  // a project with no tags asks the first mate for some, with the person's
  // words as their own message and a typed note beside them. A refusal
  // answers its typed reason, and nothing is sent.
  "miko:projects:suggest-tags": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([tagSuggestionRequestSchema]),
    response: tagSuggestionResultSchema,
  },
  // Check existing tasks (docs/task-tags.md, `tag-check.md`): each project
  // with tags, or the one named with the tags to count for, as its Tags
  // group draws it. Settings and the first mate's `project-tag-check` line
  // read it.
  "miko:projects:tag-checks": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([tagCheckReadSchema.optional()]),
    response: z.array(tagCheckViewSchema),
  },
  // Start or stop a project's check; a refusal throws its words.
  "miko:projects:tag-check": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([tagCheckChangeSchema]),
    response: tagCheckViewSchema,
  },
  // The captain's presentation choices, held by the core so a fresh window
  // profile cannot forget them (src/shared/preferences.ts).
  // The first mate's show-settings (primitives/app-actions.md): the
  // captain's window opens Settings on the section and item, as a panel's
  // point.openSettings does, and nothing is stored.
  "miko:settings:show": {
    effect: "change",
    surface: "core",
    reach: "home",
    request: z.tuple([settingsShowSchema]),
    response: okSchema,
  },
  "miko:settings:appearance:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: appearanceSchema,
  },
  // The person's own color themes worked out, for a view that holds none of
  // the math, as the phone draws them under Yours (`own-themes-worked.md`).
  "miko:settings:own-themes:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: z.strictObject({ themes: z.array(workedOwnThemeSchema) }),
  },
  // The person's own styles and color themes, one list kept here and shown by
  // every window (`shared-own-list.md`; docs/themes.md, "Your own themes").
  "miko:settings:own-list:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: ownListSchema,
  },
  // Either half replaced whole: the first mate's own-style and own-theme lines.
  "miko:settings:own-list:set": {
    effect: "change",
    surface: "core",
    reach: "home",
    request: z.tuple([ownListChangeSchema]),
    response: ownListSchema,
  },
  // Remove in any window's Settings.
  "miko:settings:own-list:remove": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([ownListRemovalSchema]),
    response: ownListSchema,
  },
  // A computer's own list joining this one, once, on its first connect after the update.
  "miko:settings:own-list:join": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([ownListSchema]),
    response: ownListJoinedSchema,
  },
  "miko:settings:appearance:set": {
    effect: "change",
    surface: "core",
    reach: "home",
    request: z.tuple([appearanceSchema]),
    response: appearanceSchema,
  },
  // The look's crew grouping alone (`crew-grouping`): a phone reads it at each
  // reach and keeps the first answer as its own choice when it has none, and an
  // older phone's Appearance reads and sets it (`crew-grouping-none`).
  "miko:settings:crew-grouping:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: z.strictObject({ grouping: crewGroupingSchema }),
  },
  "miko:settings:crew-grouping:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.strictObject({ grouping: crewGroupingSchema })]),
    response: z.strictObject({ grouping: crewGroupingSchema }),
  },
  // The settings a panel reads (`settings.current`, primitives/live-reads.md):
  // each named line's panel value, by name, and never a line without one.
  "miko:settings:current": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([panelSettingNamesSchema]),
    response: z.record(z.string(), z.record(z.string(), z.unknown())),
  },
  "miko:settings:layout:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: layoutSchema,
  },
  "miko:settings:layout:set": {
    effect: "change",
    surface: "core",
    reach: "home",
    request: z.tuple([layoutSchema, layoutMoveSchema.optional()]),
    response: layoutSchema,
  },
  // The host-owned switch over the captain's own panels (talk-to-personalize
  // Step 5). Only the window writes it, and only `enabled`: the reason is
  // the core's - `captain` here, `safe-mode` when a boot decides it.
  "miko:settings:panels:set": {
    effect: "change",
    surface: "core",
    // Held at the first mate's own computer: Miko Crew offered this to no paired view (docs/fork-brand.md).
    reach: "home",
    request: z.tuple([z.boolean()]),
    response: personalPanelsSchema,
  },
  // Every preference as ONE value, the `shell.preferences` read
  // (talk-to-personalize Step 1): what the host applies to the window on
  // the captain's behalf, pushed whole on every write, whoever wrote it.
  "miko:shell:preferences": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: shellPreferencesSchema,
  },
  // The two switches (roadmap 1.4, `src/shared/sharing.ts`): what may leave
  // this machine for us. The window sets a switch, says the payload was
  // viewed, reads the payload, and answers the one-time ask; every write
  // pushes the whole view as `miko:sharing`.
  "miko:settings:sharing:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: sharingViewSchema,
  },
  "miko:settings:sharing:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([sharingChannelSchema, z.boolean()]),
    response: sharingViewSchema,
  },
  "miko:settings:sharing:viewed": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([sharingChannelSchema]),
    response: sharingViewSchema,
  },
  "miko:settings:sharing:preview": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: sharingPreviewSchema,
  },
  "miko:settings:sharing:ask": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([sharingAskAnswerSchema]),
    response: sharingViewSchema,
  },
  // A paired phone hands one of its usage events to its computer, which
  // sends it only while its own Diagnostics would (docs/sharing.md, "A
  // phone's events"). The answer says nothing of the switch.
  "miko:settings:sharing:phone": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([phoneDiagnosticSchema]),
    response: z.null(),
  },
  // A paired phone's Report sheet (docs/sharing.md, "A report of a model's
  // words"): the facts a report of a card or the first mate's reply would
  // carry, read before the person sends it, and whether this computer can
  // send one now.
  "miko:settings:sharing:report-preview": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([outputReportTargetSchema]),
    response: outputReportPreviewSchema,
  },
  // The person pressed Send on a paired phone's Report sheet: the computer
  // sends the report once, whatever Diagnostics says, and answers how it went.
  "miko:settings:sharing:report": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([outputReportRequestSchema]),
    response: outputReportAnswerSchema,
  },
  "miko:settings:dictation:get": {
    effect: "read",
    surface: "core",
    reach: "home",
    request: z.tuple([]),
    response: dictationSettingsSchema,
  },
  "miko:settings:dictation:set": {
    effect: "change",
    surface: "core",
    reach: "home",
    request: z.tuple([dictationSettingsSchema]),
    response: dictationSettingsSchema,
  },
  "miko:settings:runbooks:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: z.array(runbookViewSchema),
  },
  "miko:runbooks:files": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([runbookFolderRequestSchema]),
    response: z.array(z.string()),
  },
  "miko:runbooks:read": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([
      runbookFolderRequestSchema,
      z.string().min(1),
      z.number().int().nonnegative(),
    ]),
    response: z.strictObject({ data: z.string(), size: z.number().int().nonnegative() }),
  },
  "miko:settings:runbooks:copy": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string(), z.string(), z.string().min(1)]),
    response: z.array(runbookViewSchema),
  },
  "miko:settings:runbooks:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string(), z.boolean()]),
    response: z.array(runbookViewSchema),
  },
  /**
   * Applies a project runbook's waiting change at the commit Settings showed,
   * refused when the change moved since (docs/runbooks.md, "From a project").
   */
  "miko:settings:runbooks:apply": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string(), z.string()]),
    response: z.array(runbookViewSchema),
  },
  /** The panels repositories' own folders bring, by project (docs/project-files.md, "Panels"). */
  "miko:settings:project-panels:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: z.array(projectPanelViewSchema),
  },
  /**
   * A project panel's switch: off is a plain switch; on turns back on one
   * already added in its project, or puts up its add card.
   */
  "miko:settings:project-panels:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string(), z.boolean()]),
    response: z.array(projectPanelViewSchema),
  },
  /**
   * Applies a project panel's waiting change at the commit Settings showed,
   * or puts its add card up when the change asks for more.
   */
  "miko:settings:project-panels:apply": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string(), z.string()]),
    response: z.array(projectPanelViewSchema),
  },
  /** Removes an added runbook, as the first mate's install_plugin remove does (docs/runbooks.md). */
  "miko:settings:runbooks:remove": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string()]),
    response: z.array(runbookViewSchema),
  },
  /** The panels added from elsewhere, with what the public list last said of each (docs/personal-panels.md, "Updates and withdrawals"). */
  "miko:settings:added-panels:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: z.array(addedPanelViewSchema),
  },
  /** Removes an added panel by its record, whether or not it draws now. */
  "miko:settings:added-panels:remove": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string()]),
    response: z.array(addedPanelViewSchema),
  },
  /** Asks for the newest listed version of an added panel or runbook, as the first mate's add does. */
  "miko:settings:added:update": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string()]),
    response: addedUpdateAnswerSchema,
  },
  /** Turns back on an added panel or runbook a harmful withdrawal stopped. */
  "miko:settings:added:turn-on": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string()]),
    response: z.object({ ok: z.literal(true) }),
  },
  /**
   * The whole public list of shared panels and runbooks as the home keeps it
   * (docs/personal-panels.md, "Adding a listed one"); true asks for it again
   * first, else it is asked for only when a day old. For the phone apps,
   * and windows from before `miko:settings:listings:find`, which answers a page.
   */
  "miko:settings:listings:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([z.boolean()]),
    response: listingsViewSchema,
  },
  /** What a question to the public list finds, at most a page of rows (docs/personal-panels.md, "Finding one"). */
  "miko:settings:listings:find": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([listedAskSchema]),
    response: listedFoundSchema,
  },
  /** Share on a panel or runbook of the captain's own (docs/listing-share.md, "Where it starts"). */
  "miko:settings:share": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([shareRequestSchema]),
    response: shareStartSchema,
  },
  /**
   * The captain's own panels and runbooks with how each stands in the public
   * list as last read; it asks for no newer list (docs/listing-share.md, "Mine").
   */
  "miko:settings:listings:mine": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: z.array(mineItemSchema),
  },
  /**
   * The same items with how each one's copy and its shared copy stand, and the
   * captain's listings no item is linked to; asked `fresh`, it reads each
   * shared copy on GitHub first (docs/listing-share.md, "Linked copies").
   */
  "miko:settings:listings:copies": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([z.boolean()]),
    response: copiesViewSchema,
  },
  /** Keeps a change of the captain's own out of later versions, or says which item a listing belongs to. */
  "miko:settings:listings:link": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([copyChangeRequestSchema]),
    response: copyChangeAnswerSchema,
  },
  /** A listing's details by its id, read from its files at the listed commit; nothing is added. */
  "miko:settings:listings:look": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string()]),
    response: listedLookSchema,
  },
  /**
   * A shared panel's picture, read from its files at the listed commit and answered only when its
   * bytes have the fingerprint the registry recorded (docs/personal-panels.md, "A panel's picture").
   */
  "miko:settings:listings:picture": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([listedPictureAskSchema]),
    response: listedPictureAnswerSchema,
  },
  /** Community's Add: the listed add asking the first mate starts, whose consent card then waits. */
  "miko:settings:listings:add": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string()]),
    response: listedAddAnswerSchema,
  },
  /** Settings, General's Crew actions row (docs/managed-policy.md, "Approval modes"). */
  "miko:settings:crew-actions:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: crewActionsViewSchema,
  },
  "miko:settings:crew-actions:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([approvalModeSchema]),
    response: crewActionsViewSchema,
  },
  /**
   * Settings, General's Hooks row (docs/hooks.md): the switch, every hook
   * found with its state, and the hooks written in Settings.
   */
  "miko:settings:hooks:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: hooksViewSchema,
  },
  /** A file a listed hook names, by the hook's id and the file's fingerprint, for the person to read. */
  "miko:settings:hooks:file": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string().min(1).max(128), z.string().regex(/^[0-9a-f]{64}$/)]),
    response: hookFileTextSchema,
  },
  /** The person's change to the Hooks row, answered with the row as it stands after; a refused one says why. */
  "miko:settings:hooks:change": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([hooksChangeSchema]),
    response: hooksViewSchema,
  },
  "miko:settings:summary-point:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: summaryPointViewSchema,
  },
  "miko:settings:summary-point:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([summaryPointSchema]),
    response: summaryPointViewSchema,
  },
  /** The Web search list (docs/web-search.md): its rows and their switches. */
  "miko:settings:web-search:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: webSearchViewSchema,
  },
  "miko:settings:web-search:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([webSearchRowSchema, z.boolean()]),
    response: webSearchViewSchema,
  },
  /** The Image generation list (docs/image-generation.md): its rows and their switches. */
  "miko:settings:image-generation:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: imageGenerationViewSchema,
  },
  "miko:settings:image-generation:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([imageGenerationRowSchema, z.boolean()]),
    response: imageGenerationViewSchema,
  },
  /** The Video generation list (docs/video-generation.md): its switch and its model. */
  "miko:settings:video-generation:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: videoGenerationViewSchema,
  },
  "miko:settings:video-generation:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([videoGenerationChoiceSchema]),
    response: videoGenerationViewSchema,
  },
  /**
   * Adds a search service with the person's key, kept in Secrets and never
   * answered back (`web-search-services.md`).
   */
  "miko:settings:web-search:add": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([searchServiceSchema, z.string().max(4096)]),
    response: webSearchAddedSchema,
  },
  /** Removes an added search service and forgets its key. */
  "miko:settings:web-search:remove": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([searchServiceSchema]),
    response: webSearchViewSchema,
  },
  "miko:settings:personal-resources:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: z.boolean(),
  },
  "miko:settings:personal-resources:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.boolean()]),
    response: z.boolean(),
  },
  // The app's own cost limit for each task, and how many recent tasks it would have asked about (docs/usage.md, "The cost limit").
  "miko:settings:cost-limit:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: appCostLimitViewSchema,
  },
  "miko:settings:cost-limit:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([costLimitSchema]),
    response: appCostLimitViewSchema,
  },
  // The reporting connection the person adds, beside custom API connections (docs/usage-report.md, "The person's reporting connection").
  "miko:settings:usage-connection:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: usageConnectionViewSchema,
  },
  "miko:settings:usage-connection:save": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([usageConnectionSaveSchema]),
    response: usageConnectionSavedSchema,
  },
  "miko:settings:usage-connection:remove": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: usageConnectionViewSchema,
  },
  // A view of this Mac follows the switch for its own notifications (docs/view.md).
  "miko:settings:notifications:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: z.boolean(),
  },
  "miko:settings:notifications:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.boolean()]),
    response: z.boolean(),
  },
} as const satisfies Record<string, ChannelDeclaration>;
