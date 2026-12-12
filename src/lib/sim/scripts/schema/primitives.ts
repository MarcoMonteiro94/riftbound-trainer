import { z } from "zod";

import type { BoundRef } from "@/lib/sim/engine";

/**
 * A binding name, an ability id, a card name: non-empty and without
 * surrounding whitespace (rejected, not trimmed, so a name stays as written
 * and two spellings of one name cannot both pass the duplicate check).
 */
export const nameSchema = z
  .string()
  .min(1)
  .refine((value) => value === value.trim(), "no surrounding whitespace");

export const boundRefSchema = z.strictObject({ bound: nameSchema }) satisfies z.ZodType<BoundRef>;
