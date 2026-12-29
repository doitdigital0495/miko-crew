import { z } from "zod";
import { secretRefSchema } from "./secretRef.ts";

// Linked credentials, such as 1Password's (docs/secrets.md, "Linked credentials").

export const secretLinkedMetaSchema = z.strictObject({
  source: z.literal("onepassword"),
  connection: z.string().min(1),
  vaultName: z.string().min(1),
  itemName: z.string().min(1),
  fieldName: z.string().min(1),
});
export type SecretLinkedMeta = z.infer<typeof secretLinkedMetaSchema>;

export const secretLinkedHistorySchema = z.strictObject({
  ref: secretRefSchema,
  source: z.literal("onepassword"),
  vaultId: z.string().min(1),
  vaultName: z.string().min(1),
  itemId: z.string().min(1),
  itemName: z.string().min(1),
  fieldId: z.string().min(1),
  fieldName: z.string().min(1),
  itemUpdatedAt: z.number().optional(),
});
export type SecretLinkedHistory = z.infer<typeof secretLinkedHistorySchema>;

export const secretLinkTargetInputSchema = z.strictObject({
  source: z.literal("onepassword"),
  vaultId: z.string().min(1),
  vaultName: z.string().min(1),
  itemId: z.string().min(1),
  itemName: z.string().min(1),
  fieldId: z.string().min(1),
  fieldName: z.string().min(1),
  sectionId: z.string().optional(),
  sectionName: z.string().optional(),
});
export type SecretLinkTargetInput = z.infer<typeof secretLinkTargetInputSchema>;

export const secretLinkInputSchema = z.strictObject({
  label: z.string().trim().min(1),
  environment: z.string(),
  target: secretLinkTargetInputSchema,
});
export type SecretLinkInput = z.infer<typeof secretLinkInputSchema>;
