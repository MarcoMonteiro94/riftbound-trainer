import { z } from "zod";

import { CARD_TYPES, KEYWORD_IDS, type ObjectFilter } from "@/lib/sim/engine";

import { numberComparisonSchema } from "./amount";
import { boundRefSchema, nameSchema } from "./primitives";

const cardTypeSchema = z.enum(CARD_TYPES);

export const objectFilterSchema: z.ZodType<ObjectFilter> = z.lazy(() =>
  z.strictObject({
    type: z.union([cardTypeSchema, z.array(cardTypeSchema).min(1)]).optional(),
    controller: z.enum(["friendly", "enemy"]).optional(),
    location: z.enum(["here", "battlefield", "base"]).optional(),
    tags: z.array(nameSchema).min(1).optional(),
    keyword: z.enum(KEYWORD_IDS).optional(),
    might: numberComparisonSchema.optional(),
    cost: numberComparisonSchema.optional(),
    exhausted: z.boolean().optional(),
    self: z.boolean().optional(),
    in: boundRefSchema.optional(),
    not: objectFilterSchema.optional(),
    anyOf: z.array(objectFilterSchema).min(2).optional(),
  }),
);
