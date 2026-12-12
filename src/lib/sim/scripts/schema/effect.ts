import { z } from "zod";

import { CARD_TYPES, type EffectOp, type EffectSpec } from "@/lib/sim/engine";

import { powerSymbolSchema } from "./cost";
import { durationSchema } from "./duration";
import { objectFilterSchema } from "./filter";
import { keywordIdSchema, keywordInstanceSchema } from "./keyword";
import { boundRefSchema } from "./primitives";

export const effectOpSchema: z.ZodType<EffectOp> = z.lazy(() =>
  z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("setBaseMight"), value: z.number().int().nonnegative() }),
    z.strictObject({
      kind: z.literal("modifyMight"),
      amount: z.number().int(),
      min: z.number().int().optional(),
      max: z.number().int().optional(),
    }),
    z.strictObject({ kind: z.literal("grantKeyword"), keyword: keywordInstanceSchema }),
    z.strictObject({ kind: z.literal("removeKeyword"), keyword: keywordIdSchema }),
    z.strictObject({
      kind: z.literal("modifyCost"),
      energy: z.number().int().optional(),
      power: z.array(powerSymbolSchema).min(1).optional(),
    }),
    z.strictObject({
      kind: z.literal("permission"),
      fromZone: z.enum(["hand", "trash", "mainDeck", "banishment"]).optional(),
      toLocation: z.enum(["here", "battlefield", "base"]).optional(),
      timing: z.enum(["action", "reaction"]).optional(),
      types: z.array(z.enum(CARD_TYPES)).min(1).optional(),
    }),
    z.strictObject({ kind: z.literal("untargetable"), by: z.literal("enemy").optional() }),
  ]),
);

export const effectSpecSchema: z.ZodType<EffectSpec> = z.lazy(() =>
  z.strictObject({
    affects: z.union([
      z.literal("self"),
      boundRefSchema,
      z.strictObject({ player: z.enum(["you", "opponent"]) }),
      objectFilterSchema,
    ]),
    op: effectOpSchema,
    duration: durationSchema,
  }),
);
