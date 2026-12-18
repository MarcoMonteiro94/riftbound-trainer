import { z } from "zod";

import type { StepKinds, TargetCount } from "@/lib/sim/engine";

import { amountSchema, fixedAmountSchema } from "../amount";
import { conditionSchema } from "../condition";
import { objectFilterSchema } from "../filter";
import { chooserExprSchema, nameSchema, playerExprSchema, seatOrderSchema } from "../primitives";

/*
 * Schemas of the target steps (`engine/dsl/targets.ts`, 355.6–355.14). The
 * filter is behind `z.lazy`: this module loads while the step ↔ ability ↔
 * keyword cycle of the schemas is still being evaluated.
 */

const positive = z.number().int().positive();

/** Exactly n, up to n (355.13) or any number. */
export const targetCountSchema = z.union([
  z.strictObject({ exact: positive }),
  z.strictObject({ upTo: positive }),
  z.literal("anyNumber"),
]) satisfies z.ZodType<TargetCount>;

export const chooseStepSchema = z.strictObject({
  kind: z.literal("choose"),
  filter: z.lazy(() => objectFilterSchema),
  count: targetCountSchema,
  bind: nameSchema,
  condition: z.lazy(() => conditionSchema).optional(),
  /** "… with total Might N or less": a cap on the sum of the chosen units' Might. */
  maxTotalMight: z.lazy(() => amountSchema).optional(),
  /** `"resolution"`: chosen while resolving instead of a target chosen while playing. */
  when: z.literal("resolution").optional(),
  /** Who chooses when `when` is `"resolution"` (relative player or `"each"`). */
  chooser: chooserExprSchema.optional(),
  /** Explicit seat order for `chooser: "each"` (default: Turn Player first). */
  order: seatOrderSchema.optional(),
  /** Only offers Equipment whose Equip cost can be paid through Weaponmaster (#787). */
  payableEquip: z.literal(true).optional(),
}) satisfies z.ZodType<StepKinds["choose"]>;

export const chooseEachLocationStepSchema = z.strictObject({
  kind: z.literal("chooseEachLocation"),
  filter: z.lazy(() => objectFilterSchema),
  count: targetCountSchema,
  bind: nameSchema,
  chooser: playerExprSchema.optional(),
}) satisfies z.ZodType<StepKinds["chooseEachLocation"]>;

export const chooseOptionStepSchema = z
  .strictObject({
    kind: z.literal("chooseOption"),
    options: z.array(z.string().min(1)).min(2),
    chooser: playerExprSchema.optional(),
    bind: nameSchema,
  })
  .refine((step) => new Set(step.options).size === step.options.length, {
    message: "chooseOption options must be distinct",
    path: ["options"],
  }) satisfies z.ZodType<StepKinds["chooseOption"]>;

/** 355.14: at most `total` targets (355.14.c), so `upTo` above it is a mistake. */
export const splitStepSchema = z
  .strictObject({
    kind: z.literal("split"),
    filter: z.lazy(() => objectFilterSchema),
    total: fixedAmountSchema,
    upTo: positive.optional(),
    bind: nameSchema,
    condition: z.lazy(() => conditionSchema).optional(),
  })
  .refine(
    (step) => typeof step.total !== "number" || step.upTo === undefined || step.upTo <= step.total,
    {
      message: "cannot split among more targets than the amount (355.14.c)",
      path: ["upTo"],
    },
  ) satisfies z.ZodType<StepKinds["split"]>;

export const TARGET_STEP_SCHEMAS = [
  chooseStepSchema,
  chooseOptionStepSchema,
  chooseEachLocationStepSchema,
  splitStepSchema,
] as const;
