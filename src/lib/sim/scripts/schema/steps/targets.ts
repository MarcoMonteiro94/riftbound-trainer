import { z } from "zod";

import type { StepKinds, TargetCount } from "@/lib/sim/engine";

import { amountSchema } from "../amount";
import { conditionSchema } from "../condition";
import { objectFilterSchema } from "../filter";
import { nameSchema } from "../primitives";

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
}) satisfies z.ZodType<StepKinds["choose"]>;

/** 355.14: at most `total` targets (355.14.c), so `upTo` above it is a mistake. */
export const splitStepSchema = z
  .strictObject({
    kind: z.literal("split"),
    filter: z.lazy(() => objectFilterSchema),
    total: positive,
    upTo: positive.optional(),
    bind: nameSchema,
    condition: z.lazy(() => conditionSchema).optional(),
  })
  .refine((step) => step.upTo === undefined || step.upTo <= step.total, {
    message: "cannot split among more targets than the amount (355.14.c)",
    path: ["upTo"],
  }) satisfies z.ZodType<StepKinds["split"]>;

export const TARGET_STEP_SCHEMAS = [chooseStepSchema, splitStepSchema] as const;
