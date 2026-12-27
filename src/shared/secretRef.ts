import { z } from "zod";

/** A secret's name as every record and request writes it (`./secrets.ts`). */
export const secretRefSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/);
