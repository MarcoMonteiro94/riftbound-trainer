import { z } from "zod";

import type { Amount, NumberComparison } from "@/lib/sim/engine";

import { objectFilterSchema } from "./filter";
import { boundRefSchema } from "./primitives";

export const amountSchema = z.union([
  z.number().int().nonnegative(),
  z.strictObject({ upTo: z.number().int().positive() }),
  z.literal("any"),
  boundRefSchema,
  // Lazy: `filter.ts` imports this module for `numberComparisonSchema`.
  z.strictObject({ countOf: z.lazy(() => objectFilterSchema) }),
]) satisfies z.ZodType<Amount>;

export const numberComparisonSchema = z.strictObject({
  op: z.enum(["eq", "lt", "lte", "gt", "gte"]),
  value: z.number().int(),
}) satisfies z.ZodType<NumberComparison>;
