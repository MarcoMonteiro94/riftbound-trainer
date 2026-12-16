import { z } from "zod";

import { POWER_SYMBOLS, type CostExpr, type PowerSymbol } from "@/lib/sim/engine";

import { conditionSchema } from "./condition";
import { objectFilterSchema } from "./filter";
import { nameSchema } from "./primitives";

export const powerSymbolSchema = z.enum(POWER_SYMBOLS) satisfies z.ZodType<PowerSymbol>;

/** An object cost part of a cost (kill, exhaust, recycle…). */
const objectCostSchema = z.strictObject({
  count: z.union([z.number().int().positive(), z.literal("anyNumber")]).optional(),
  filter: z.lazy(() => objectFilterSchema),
});

export const costSchema = z.strictObject({
  energy: z.number().int().nonnegative().optional(),
  power: z.array(powerSymbolSchema).min(1).optional(),
  exhaustSelf: z.literal(true).optional(),
  recycleSelf: z.literal(true).optional(),
  banishSelf: z.literal(true).optional(),
  killSelf: z.literal(true).optional(),
  disempowerSelf: z.literal(true).optional(),
  spendXp: z.number().int().positive().optional(),
  discard: z
    .strictObject({
      count: z.number().int().positive(),
      filter: z.lazy(() => objectFilterSchema).optional(),
    })
    .optional(),
  recycleFromTrash: z
    .strictObject({
      count: z.number().int().positive(),
      filter: z.lazy(() => objectFilterSchema).optional(),
    })
    .optional(),
  kill: objectCostSchema.optional(),
  exhaust: objectCostSchema.optional(),
  recycle: objectCostSchema.optional(),
  returnToHand: objectCostSchema.optional(),
  banish: objectCostSchema.optional(),
  spendBuff: objectCostSchema.optional(),
  payAny: z.strictObject({ of: z.enum(["energy", "power"]), bind: nameSchema }).optional(),
}) satisfies z.ZodType<CostExpr>;

/** The cost of a printed additional cost: Energy/Power, cards, objects, XP or buffs. */
export const additionalCostExprSchema = z
  .strictObject({
    energy: z.number().int().nonnegative().optional(),
    power: z.array(powerSymbolSchema).min(1).optional(),
    spendXp: z.number().int().positive().optional(),
    discard: z
      .strictObject({
        count: z.number().int().positive(),
        filter: z.lazy(() => objectFilterSchema).optional(),
      })
      .optional(),
    kill: objectCostSchema.optional(),
    exhaust: objectCostSchema.optional(),
    recycle: objectCostSchema.optional(),
    returnToHand: objectCostSchema.optional(),
    banish: objectCostSchema.optional(),
    spendBuff: objectCostSchema.optional(),
    payAny: z.strictObject({ of: z.enum(["energy", "power"]), bind: nameSchema }).optional(),
  })
  .refine(
    (cost) =>
      cost.energy !== undefined ||
      cost.power !== undefined ||
      cost.spendXp !== undefined ||
      cost.discard !== undefined ||
      cost.kill !== undefined ||
      cost.exhaust !== undefined ||
      cost.recycle !== undefined ||
      cost.returnToHand !== undefined ||
      cost.banish !== undefined ||
      cost.spendBuff !== undefined ||
      cost.payAny !== undefined,
    "an additional cost needs at least one part",
  )
  .refine(
    (cost) =>
      cost.payAny === undefined ||
      (cost.discard === undefined &&
        cost.kill === undefined &&
        cost.exhaust === undefined &&
        cost.recycle === undefined &&
        cost.returnToHand === undefined &&
        cost.banish === undefined &&
        cost.spendBuff === undefined),
    "a payAny additional cost cannot also take objects",
  );

const additionalCostModifierSchema = z
  .strictObject({
    ignore: z
      .strictObject({
        energy: z.literal(true).optional(),
        power: z.literal(true).optional(),
        all: z.literal(true).optional(),
      })
      .refine(
        (ignore) => ignore.energy === true || ignore.power === true || ignore.all === true,
        "ignore needs energy, power or all",
      )
      .optional(),
    discount: z
      .strictObject({
        component: z.enum(["energy", "power"]).optional(),
        amount: z.number().int().positive().optional(),
        fromPaid: z.enum(["energy", "power"]).optional(),
        perPaid: z.number().int().positive().optional(),
      })
      .refine(
        (discount) =>
          [discount.amount, discount.fromPaid, discount.perPaid].filter(
            (value) => value !== undefined,
          ).length === 1,
        "a discount takes exactly one of amount, fromPaid or perPaid",
      )
      .optional(),
  })
  .refine(
    (modifier) => (modifier.ignore === undefined) !== (modifier.discount === undefined),
    "a paid modifier is an ignore or a discount",
  );

export const additionalCostSchema = z.strictObject({
  id: nameSchema,
  optional: z.literal(true).optional(),
  condition: conditionSchema.optional(),
  cost: additionalCostExprSchema,
  bind: nameSchema.optional(),
  paid: z.array(additionalCostModifierSchema).min(1).optional(),
});

export type AdditionalCostExprInput = z.infer<typeof additionalCostExprSchema>;
