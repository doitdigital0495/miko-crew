import { z } from "zod";
import { crewSpeedSchema } from "../crewSpeed";
import { localOrchestratorSettingSchema, localOrchestratorViewSchema } from "../localOrchestrator";
import { modelCheckSchema } from "../modelCheck";
import { modelSlotsViewSchema, reasoningChoiceSchema, slotSchema } from "../modelSlots";
import {
  modelsCatalogViewSchema,
  piModelRefViewSchema,
  quotaSnapshotViewSchema,
  routingSettingsSchema,
} from "../quota";
import type { ChannelDeclaration } from "./common";

/** The first mate's account and model, quota, routing and the models crewmates use. */
export const modelChannels = {
  "miko:settings:firstmate-account:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: z.string().nullable(),
  },
  "miko:settings:firstmate-account:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string().nullable()]),
    response: z.string().nullable(),
  },
  "miko:quota:snapshot": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: quotaSnapshotViewSchema.nullable(),
  },
  "miko:quota:refresh": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: quotaSnapshotViewSchema.nullable(),
  },
  // The person opened Subscriptions: an allowance read only on a press is
  // read now (docs/quota.md).
  "miko:quota:opened": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: quotaSnapshotViewSchema.nullable(),
  },
  // Check for new models on one account's row: its model list read now,
  // with no model turn (docs/model-lists.md, "Checking one account now").
  // A last element names the computer that runs work whose own account it
  // is (`model-check-on-computers`).
  "miko:models:check": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string().min(1).max(200), z.string().min(1).max(64).optional()]),
    response: modelCheckSchema,
  },
  "miko:quota:models": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: modelsCatalogViewSchema.nullable(),
  },
  "miko:settings:routing:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: routingSettingsSchema,
  },
  "miko:settings:routing:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([routingSettingsSchema]),
    response: routingSettingsSchema,
  },
  "miko:settings:firstmate-model:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: piModelRefViewSchema.nullable(),
  },
  "miko:settings:firstmate-model:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([piModelRefViewSchema.nullable()]),
    response: piModelRefViewSchema.nullable(),
  },
  // The dev-only local seat (roadmap 1.7): a packaged build answers
  // `available: false` and refuses the write; docs/local-orchestrator.md.
  "miko:settings:local-orchestrator:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: localOrchestratorViewSchema,
  },
  "miko:settings:local-orchestrator:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([localOrchestratorSettingSchema]),
    response: localOrchestratorViewSchema,
  },
  "miko:models:available": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: z.array(piModelRefViewSchema),
  },
  "miko:models:slots": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: modelSlotsViewSchema,
  },
  "miko:models:slots:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    /** key, slot, on - adds or removes one slot from an offering's membership. */
    request: z.tuple([z.string(), slotSchema, z.boolean()]),
    response: modelSlotsViewSchema,
  },
  "miko:models:speed:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string(), crewSpeedSchema]),
    response: modelSlotsViewSchema,
  },
  "miko:models:reasoning:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string(), slotSchema, reasoningChoiceSchema.nullable()]),
    response: modelSlotsViewSchema,
  },
  /**
   * Chooses OpenAI's Persistent reasoning for one offering in one level
   * (docs/model-lists.md, "Persistent"): saved as Max with a Persistent mark,
   * refused where no account's list offers it.
   */
  "miko:models:reasoning:persistent:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.string(), slotSchema]),
    response: modelSlotsViewSchema,
  },
  "miko:models:slots:reset": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.union([z.tuple([]), z.tuple([z.string()])]),
    response: modelSlotsViewSchema,
  },
} as const satisfies Record<string, ChannelDeclaration>;
