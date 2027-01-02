import { z } from "zod";
import {
  automationLabelsSchema,
  automationListSchema,
  automationNotesSchema,
  automationPreviewOptionsSchema,
  automationPreviewSchema,
  automationRuleSchema,
  automationRunSchema,
  automationSaveSchema,
  automationSpecSchema,
  automationWatchPreviewOptionsSchema,
  automationWatchPreviewSchema,
} from "../automation";
import { keptJobsViewSchema, keptJobViewSchema, keptRemoveResultSchema } from "../keptJobs";
import {
  observeLiveSchema,
  observeSessionDetailSchema,
  observeSessionSummarySchema,
} from "../observe";
import {
  usageReportingSchema,
  usageSummarySchema,
  usageTaskCostsSchema,
  usageTasksSchema,
} from "../usage";
import {
  usageQuerySchema,
  usageTaskCostsQuerySchema,
  usageTasksQuerySchema,
  usageWrappedQuerySchema,
} from "../usageReadArgs";
import { usageWrappedRefusalSchema, usageWrappedSchema } from "../usageWrapped";
import { commitSchema } from "../workIdentity";
import type { ChannelDeclaration } from "./common";

export const activityChannels = {
  "miko:observe:enabled": {
    effect: "read",
    surface: "core",
    reach: "home",
    request: z.tuple([]),
    response: z.object({ enabled: z.boolean() }),
  },
  "miko:observe:sessions": {
    effect: "read",
    surface: "core",
    reach: "home",
    request: z.tuple([]),
    response: z.array(observeSessionSummarySchema),
  },
  "miko:observe:detail": {
    effect: "read",
    surface: "core",
    reach: "home",
    request: z.tuple([z.string()]),
    response: observeSessionDetailSchema,
  },
  "miko:observe:live": {
    effect: "read",
    surface: "core",
    reach: "home",
    request: z.tuple([z.string()]),
    response: observeLiveSchema,
  },
  // Settings → Automation (docs/automation.md): the schedules as rules.
  // They run only where Firstmate lives; a Mac that controls it reads and
  // changes the same rules, so each reaches views.
  "miko:automation:list": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: automationListSchema,
  },
  "miko:automation:history": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string().min(1)]),
    response: z.array(automationRunSchema),
  },
  // The next dates a schedule would run; it sends nothing and changes nothing.
  "miko:automation:preview": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([automationSpecSchema, automationPreviewOptionsSchema.optional()]),
    response: automationPreviewSchema,
  },
  // A watch's read made once from Setup's Preview, its first lines; it changes nothing.
  "miko:automation:watch-preview": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([automationSpecSchema, automationWatchPreviewOptionsSchema.optional()]),
    response: automationWatchPreviewSchema,
  },
  "miko:automation:save": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([automationSaveSchema]),
    response: automationRuleSchema,
  },
  // The captain's Apply of a file rule's waiting change, at the commit
  // Settings showed (docs/project-files.md, "Apply"); null once it removed the rule.
  "miko:automation:apply": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string().min(1), commitSchema]),
    response: automationRuleSchema.nullable(),
  },
  "miko:automation:state": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string().min(1), z.enum(["pause", "resume"])]),
    response: automationRuleSchema,
  },
  // A rule's notes: the newest version (`current`) or every version
  // (`all`), newest first, and the captain's edit or clear, answering the
  // version it saved (docs/automation.md, "A rule's notes"). Saving makes
  // no new revision of the rule.
  "miko:automation:notes": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string().min(1), z.enum(["current", "all"])]),
    response: z.array(automationNotesSchema),
  },
  "miko:automation:notes-save": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string().min(1), z.string()]),
    response: automationNotesSchema.nullable(),
  },
  // A rule's labels, replacing the ones it had (docs/automation.md, "Labels").
  // The one door: the Scheduler is the only writer. It makes no new revision.
  "miko:automation:labels": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string().min(1), automationLabelsSchema]),
    response: automationRuleSchema,
  },
  "miko:automation:pause-all": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: z.object({ paused: z.number().int() }),
  },
  "miko:automation:delete": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string().min(1)]),
    response: z.object({ id: z.string() }),
  },
  // Kept running (docs/leftover-programs.md, "Kept running"): the jobs the
  // captain asked to keep past their task's close, recorded at the home,
  // and one's own check or remove, run on the computer it runs on.
  "miko:automation:kept": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: keptJobsViewSchema,
  },
  "miko:automation:kept-check": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string().min(1).max(256)]),
    response: keptJobViewSchema,
  },
  "miko:automation:kept-remove": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string().min(1).max(256)]),
    response: keptRemoveResultSchema,
  },
  "miko:automation:kept-forget": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string().min(1).max(256)]),
    response: z.object({ id: z.string() }),
  },
  // Settings → Usage (docs/usage.md): the usage ledger over a period and a
  // kind of work, in tokens and in estimated dollars at once. This Mac's
  // own: a Mac that controls it has no Usage tab.
  "miko:usage:summary": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([usageQuerySchema]),
    response: usageSummarySchema,
  },
  // Usage's recent tasks: recorded usage in a period and kind of work,
  // ordered by creation time or estimated cost before the limit.
  "miko:usage:tasks": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([usageTasksQuerySchema]),
    response: usageTasksSchema,
  },
  // Usage's Cost per task: each task finished in a period, and in the window
  // before it, with what it and its reviews spent.
  "miko:usage:task-costs": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([usageTaskCostsQuerySchema]),
    response: usageTaskCostsSchema,
  },
  // Usage's Wrapped numbers: what the crew did over a period, counts and
  // measures only, never a project name, a task title or a card's words.
  "miko:usage:wrapped": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([usageWrappedQuerySchema]),
    response: usageWrappedSchema,
  },
  // Why the last Wrapped read of a period failed, for the view that shows it.
  "miko:usage:wrapped-refusal": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([usageWrappedQuerySchema]),
    response: usageWrappedRefusalSchema,
  },
  // Usage's reporting line: the host the usage report sends every model's work to, or where only Claude's own records go.
  "miko:usage:reporting": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: usageReportingSchema,
  },
} as const satisfies Record<string, ChannelDeclaration>;
