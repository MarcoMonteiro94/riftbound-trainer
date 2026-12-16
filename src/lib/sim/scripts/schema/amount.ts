import { z } from "zod";

import {
  TURN_COUNTER_EVENTS,
  type Amount,
  type DynamicAmount,
  type FixedAmount,
  type NumberComparison,
} from "@/lib/sim/engine";

import { objectFilterSchema } from "./filter";
import { boundRefSchema, nameSchema } from "./primitives";

/** The source itself or a bound object, for an attribute amount. */
export const objectValueRefSchema = z.union([z.literal("self"), boundRefSchema]);

/** A dynamic amount: bound, counted, an object attribute or a turn/player value. */
export const dynamicAmountSchema: z.ZodType<DynamicAmount> = z.lazy(() =>
  z.union([
    boundRefSchema,
    // Lazy: `filter.ts` imports this module for `numberComparisonSchema`.
    z.strictObject({ countOf: z.lazy(() => objectFilterSchema) }),
    z.strictObject({ highestMightOf: z.lazy(() => objectFilterSchema) }),
    z.strictObject({ playedThisTurn: z.enum(["you", "opponent"]) }),
    z.strictObject({ mightOf: objectValueRefSchema }),
    z.strictObject({
      costOf: objectValueRefSchema,
      part: z.enum(["energy", "power"]).optional(),
    }),
    z.strictObject({ damageOn: objectValueRefSchema }),
    z.strictObject({ assaultOf: objectValueRefSchema }),
    z.strictObject({ shieldOf: objectValueRefSchema }),
    z.strictObject({ negate: z.lazy(() => fixedAmountSchema) }),
    z.strictObject({ countersOn: objectValueRefSchema, counter: nameSchema.optional() }),
    z.strictObject({ points: z.enum(["you", "opponent"]) }),
    z.strictObject({ heldPointsThisTurn: z.enum(["you", "opponent"]) }),
    z.strictObject({
      turnCount: z.strictObject({
        event: z.enum(TURN_COUNTER_EVENTS),
        whose: z.enum(["you", "opponent"]),
      }),
    }),
    z.strictObject({
      tagsAmong: z.array(nameSchema).min(1),
      of: z.lazy(() => objectFilterSchema).optional(),
    }),
    z.strictObject({ excessDamage: z.literal(true) }),
    z.strictObject({
      multiply: z.strictObject({
        factor: z.number().int().positive(),
        amount: fixedAmountSchema,
      }),
    }),
    z.strictObject({ empowerTimesOf: objectValueRefSchema }),
    z.strictObject({ dealtDamageThisTurn: objectValueRefSchema }),
    z.strictObject({ attachmentMightOf: objectValueRefSchema }),
    z.strictObject({ countOfSeats: boundRefSchema, whose: z.enum(["you", "opponent"]).optional() }),
  ]),
);

/** A non-negative amount known when it is read (no "up to", no "any"). */
export const fixedAmountSchema = z.union([
  z.number().int().nonnegative(),
  dynamicAmountSchema,
  z.strictObject({ live: dynamicAmountSchema }),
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
