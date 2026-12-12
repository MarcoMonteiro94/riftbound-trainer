import { z } from "zod";

import { abilitySchema } from "./ability";
import { keywordInstanceSchema } from "./keyword";
import { nameSchema } from "./primitives";

/** A card's behaviour: its printed abilities and keywords, keyed by card name. */
export const cardScriptSchema = z.strictObject({
  name: nameSchema,
  abilities: z.array(abilitySchema),
  keywords: z.array(keywordInstanceSchema).min(1).optional(),
});

export type CardScript = z.infer<typeof cardScriptSchema>;
