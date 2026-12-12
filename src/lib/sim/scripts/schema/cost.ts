import { z } from "zod";

import { DOMAINS, type CostExpr, type PowerSymbol } from "@/lib/sim/engine";

import { objectFilterSchema } from "./filter";
import { nameSchema } from "./primitives";

export const powerSymbolSchema = z.enum([...DOMAINS, "C", "A"]) satisfies z.ZodType<PowerSymbol>;

export const costSchema = z.strictObject({
  energy: z.number().int().nonnegative().optional(),
  power: z.array(powerSymbolSchema).min(1).optional(),
  exhaustSelf: z.literal(true).optional(),
  recycleSelf: z.literal(true).optional(),
  killSelf: z.literal(true).optional(),
  spendXp: z.number().int().positive().optional(),
  discard: z
    .strictObject({
      count: z.number().int().positive(),
      filter: z.lazy(() => objectFilterSchema).optional(),
    })
    .optional(),
  payAny: z.strictObject({ of: z.enum(["energy", "power"]), bind: nameSchema }).optional(),
}) satisfies z.ZodType<CostExpr>;
