import { z } from "zod";

import { cardInstanceId, type GrantPlayFromStep, type PlayCardFromStep } from "@/lib/sim/engine";

import { fixedAmountSchema } from "../amount";
import { powerSymbolSchema } from "../cost";
import { objectFilterSchema } from "../filter";
import { boundRefSchema, nameSchema } from "../primitives";

const whoSchema = z.union([
  z.enum(["you", "opponent", "eventPlayer"]),
  z.strictObject({ ownerOf: boundRefSchema }),
  z.strictObject({ boundPlayer: boundRefSchema }),
]);

const poolCostSchema = z.strictObject({
  energy: z.number().int().nonnegative().optional(),
  power: z.array(powerSymbolSchema).min(1).optional(),
});

const locationSchema = z.union([
  z.enum(["base", "chosen", "here"]),
  z.strictObject({ kind: z.literal("here"), additional: z.literal(true) }),
  z.strictObject({
    boundLocation: nameSchema,
    force: z.literal(true).optional(),
  }),
  z.strictObject({
    boundCardLocation: nameSchema,
    force: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal("battlefield"),
    controller: z.enum(["friendly", "enemy"]).optional(),
    battlefield: nameSchema.transform(cardInstanceId).optional(),
    at: boundRefSchema.optional(),
    force: z.literal(true).optional(),
  }),
]);

const costSchema = z.strictObject({
  replaceBase: poolCostSchema.optional(),
  ignore: z
    .strictObject({
      energy: z.literal(true).optional(),
      power: z.literal(true).optional(),
      all: z.literal(true).optional(),
    })
    .refine((ignore) => ignore.energy === true || ignore.power === true || ignore.all === true, {
      message: "ignore names Energy, Power or all costs",
    })
    .optional(),
  discount: z
    .strictObject({
      component: z.enum(["energy", "power"]).optional(),
      amount: fixedAmountSchema,
      min: fixedAmountSchema.optional(),
    })
    .optional(),
  increase: poolCostSchema.optional(),
  energy: z.number().int().optional(),
  power: z.array(powerSymbolSchema).min(1).optional(),
  setTotal: poolCostSchema.optional(),
});

export const playCardFromStepSchema = z.strictObject({
  kind: z.literal("playCardFrom"),
  from: z.enum(["hand", "trash", "banishment", "mainDeck"]),
  who: whoSchema.optional(),
  actor: whoSchema.optional(),
  filter: objectFilterSchema.optional(),
  cost: costSchema.optional(),
  location: locationSchema.optional(),
  afterPlay: z.enum(["recycle", "banish"]).optional(),
  bind: nameSchema.optional(),
}) satisfies z.ZodType<PlayCardFromStep>;

export const grantPlayFromStepSchema = z.strictObject({
  kind: z.literal("grantPlayFrom"),
  fromZone: z.enum(["trash", "banishment"]),
  cost: poolCostSchema.optional(),
  bind: nameSchema.optional(),
}) satisfies z.ZodType<GrantPlayFromStep>;
