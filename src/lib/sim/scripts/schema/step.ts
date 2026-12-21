import { z } from "zod";

import type { Step } from "@/lib/sim/engine";

import { delayedAbilitySchema } from "./ability";
import { ACTION_STEP_SCHEMAS } from "./actions";
import { amountSchema } from "./amount";
import { conditionSchema } from "./condition";
import { costSchema } from "./cost";
import { nameSchema, seatOrderSchema } from "./primitives";

export const stepSchema: z.ZodType<Step> = z.lazy(() =>
  z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("sequence"), steps: z.array(stepSchema).min(1) }),
    z.strictObject({
      kind: z.literal("if"),
      condition: conditionSchema,
      then: stepSchema,
      else: stepSchema.optional(),
    }),
    z.strictObject({ kind: z.literal("may"), step: stepSchema }),
    z.strictObject({
      kind: z.literal("chooseMode"),
      count: z.number().int().positive(),
      modes: z.array(stepSchema).min(2),
      excludeChosenThisTurn: z.literal(true).optional(),
    }),
    z.strictObject({
      kind: z.literal("eachPlayer"),
      step: stepSchema,
      order: seatOrderSchema.optional(),
      bind: nameSchema.optional(),
    }),
    z.strictObject({ kind: z.literal("repeat"), times: amountSchema, step: stepSchema }),
    z.strictObject({ kind: z.literal("payToDo"), cost: costSchema, step: stepSchema }),
    z.strictObject({
      kind: z.literal("ifYouDid"),
      additional: nameSchema.optional(),
      then: stepSchema,
      else: stepSchema.optional(),
    }),
    z.strictObject({
      kind: z.literal("doThis"),
      times: z.number().int().positive().optional(),
      may: z.literal(true).optional(),
      step: stepSchema,
    }),
    z.strictObject({
      kind: z.literal("doThisWhen"),
      branches: z
        .array(
          z.strictObject({
            condition: conditionSchema.optional(),
            step: stepSchema,
            label: z.string().trim().min(1).optional(),
          }),
        )
        .min(1),
    }),
    z.strictObject({
      kind: z.literal("doModes"),
      pick: z.union([
        z.number().int().positive(),
        z.strictObject({ upTo: z.number().int().positive() }),
      ]),
      repeat: z.literal(true).optional(),
      modes: z.array(z.array(stepSchema).min(1)).min(2),
    }),
    z.strictObject({ kind: z.literal("createDelayed"), delayed: delayedAbilitySchema }),
    ...ACTION_STEP_SCHEMAS,
  ]),
);
