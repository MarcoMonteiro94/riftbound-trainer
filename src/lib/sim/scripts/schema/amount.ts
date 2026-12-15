import { z } from "zod";

import type { Amount, FixedAmount, NumberComparison } from "@/lib/sim/engine";

import { objectFilterSchema } from "./filter";
import { boundRefSchema } from "./primitives";

/** A dynamic amount: bound, counted, highest Might or cards played this turn. */
export const dynamicAmountSchema = z.union([
  boundRefSchema,
  // Lazy: `filter.ts` imports this module for `numberComparisonSchema`.
  z.strictObject({ countOf: z.lazy(() => objectFilterSchema) }),
  z.strictObject({ highestMightOf: z.lazy(() => objectFilterSchema) }),
  z.strictObject({ playedThisTurn: z.enum(["you", "opponent"]) }),
]);

/** A non-negative amount known when it is read (no "up to", no "any"). */
export const fixedAmountSchema = z.union([
  z.number().int().nonnegative(),
  dynamicAmountSchema,
]) satisfies z.ZodType<FixedAmount>;

export const amountSchema = z.union([
  z.number().int().nonnegative(),
  z.strictObject({ upTo: z.number().int().positive() }),
  z.literal("any"),
  dynamicAmountSchema,
]) satisfies z.ZodType<Amount>;

export const numberComparisonSchema = z.strictObject({
  op: z.enum(["eq", "lt", "lte", "gt", "gte"]),
  value: z.number().int(),
}) satisfies z.ZodType<NumberComparison>;
