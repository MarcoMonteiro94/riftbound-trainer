import { z } from "zod";

import { KEYWORD_IDS, type KeywordId, type KeywordInstance } from "@/lib/sim/engine";

import { abilitySchema } from "./ability";
import { costSchema } from "./cost";

export const keywordIdSchema = z.enum(KEYWORD_IDS) satisfies z.ZodType<KeywordId>;

export const keywordInstanceSchema: z.ZodType<KeywordInstance> = z.lazy(() =>
  z.strictObject({
    id: keywordIdSchema,
    value: z.union([z.number().int().nonnegative(), costSchema]).optional(),
    ability: abilitySchema.optional(),
  }),
);
