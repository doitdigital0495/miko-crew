import { z } from "zod";
import { secretRefSchema } from "./secretRef.ts";

/** A project key as the app writes it on every task (`PROJECT_KEY_PATTERN`). */
export const projectKeySchema = z.string().regex(/^[A-Z0-9]{2,4}$/);
/** The first mate's own computer in a grant; any other name is a computer that runs work by its id. */
export const GRANT_HOME_COMPUTER = "home";
/**
 * A secret's Always allowed (docs/secrets.md, "Always allowed"): any program
 * the crew runs from a task of a picked project, on a picked computer.
 */
export const secretGrantSchema = z.strictObject({
  id: z.string().min(1),
  secret: secretRefSchema,
  projects: z.array(projectKeySchema).min(1).max(200),
  computers: z.array(z.string().min(1).max(128)).min(1).max(200),
});
/** The projects and computers the person may pick for an Always allowed, as the home names them. */
export const secretGrantChoicesSchema = z.strictObject({
  projects: z.array(z.strictObject({ key: projectKeySchema, name: z.string() })),
  computers: z.array(z.strictObject({ id: z.string().min(1).max(128), label: z.string() })),
  /** Why this window can only show the grants, said in the home's words; absent where it can change them. */
  readOnly: z.string().optional(),
});
