import { z } from "zod";

import { CONTROL_DURATIONS, DELAYED_DURATIONS, type StepKinds } from "@/lib/sim/engine";

import { objectFilterSchema } from "../filter";
import { boundRefSchema, nameSchema, playerExprSchema } from "../primitives";

/*
 * Schemas of the steps that bridge the DSL to the F2 board primitives
 * (`engine/dsl/steps/board.ts`): deal, prevent, move, gainControl and
 * gainPoint. The shared schemas they read are behind `z.lazy`, like the other
 * step schemas: this module loads inside the step ↔ ability ↔ keyword cycle.
 */

const objectRefSchema = z.union([
  z.literal("self"),
  boundRefSchema,
  z.lazy(() => objectFilterSchema),
]);

const bind = nameSchema.optional();

/** A number known when the step runs: written, bound or counted (no "up to", no "any"). */
const fixedAmountSchema = z.union([
  z.number().int().nonnegative(),
  boundRefSchema,
  z.strictObject({ countOf: z.lazy(() => objectFilterSchema) }),
]);

/**
 * Two forms of one kind, so one object schema with the form checked after
 * it: `target` and `amount`, or `split` (the amount is the split step's).
 */
export const dealStepSchema = z
  .strictObject({
    kind: z.literal("deal"),
    target: objectRefSchema.optional(),
    amount: fixedAmountSchema.optional(),
    split: boundRefSchema.optional(),
    bonus: z.number().int().positive().optional(),
    bind,
    bindLethal: bind,
  })
  // Cannot `satisfies z.ZodType<DealStep>` (every field optional here): `DealStep` is the same shape.
  .check((ctx) => {
    const step = ctx.value;
    const target = step.target !== undefined || step.amount !== undefined;
    const split = step.split !== undefined;
    if (target === split || (target && (step.target === undefined || step.amount === undefined))) {
      ctx.issues.push({
        code: "custom",
        message: "a deal has a target and an amount, or a split (not both)",
        input: step,
      });
    }
    if (split && step.bonus !== undefined) {
      ctx.issues.push({
        code: "custom",
        message: "a split deal takes no bonus: Bonus Damage comes from effects (715.3)",
        path: ["bonus"],
        input: step.bonus,
      });
    }
  });

export const preventStepSchema = z.strictObject({
  kind: z.literal("prevent"),
  target: objectRefSchema,
  amount: z.union([z.number().int().positive(), z.literal("all")]),
  duration: z.enum(DELAYED_DURATIONS).optional(),
  bind,
}) satisfies z.ZodType<StepKinds["prevent"]>;

const moveDestinationSchema = z.union([
  z.literal("base"),
  z.literal("here"),
  z.literal("chosen"),
  boundRefSchema,
  z.lazy(() => objectFilterSchema),
  z.strictObject({ baseOf: objectRefSchema }),
  z.strictObject({ locationOf: objectRefSchema }),
  z.strictObject({ boundLocation: nameSchema }),
  z.strictObject({ eventLocation: z.enum(["from", "to"]) }),
]);

export const moveStepSchema = z.strictObject({
  kind: z.literal("move"),
  units: objectRefSchema,
  to: moveDestinationSchema,
  actor: playerExprSchema.optional(),
  bindFrom: nameSchema.optional(),
  bind,
}) satisfies z.ZodType<StepKinds["move"]>;

export const gainControlStepSchema = z.strictObject({
  kind: z.literal("gainControl"),
  target: objectRefSchema,
  duration: z.enum(CONTROL_DURATIONS).optional(),
  bind,
}) satisfies z.ZodType<StepKinds["gainControl"]>;

export const gainPointStepSchema = z.strictObject({
  kind: z.literal("gainPoint"),
  amount: z.union([z.number().int().positive(), boundRefSchema]).optional(),
  player: playerExprSchema.optional(),
  bind,
}) satisfies z.ZodType<StepKinds["gainPoint"]>;

export const activateConquerStepSchema = z.strictObject({
  kind: z.literal("activateConquer"),
  units: objectRefSchema,
  bind,
}) satisfies z.ZodType<StepKinds["activateConquer"]>;

export const BOARD_STEP_SCHEMAS = [
  dealStepSchema,
  preventStepSchema,
  moveStepSchema,
  gainControlStepSchema,
  gainPointStepSchema,
  activateConquerStepSchema,
] as const;
