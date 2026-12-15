import { z } from "zod";

import type { StepKinds } from "@/lib/sim/engine";

import { powerSymbolSchema } from "../cost";
import { boundRefSchema, nameSchema } from "../primitives";

/*
 * Schema of the Add step (`engine/dsl/steps/resources.ts`, 430). Like the
 * other step schemas it reads the shared ones behind `z.lazy`.
 */

/** A number known when the step runs: fixed or bound ("that much"). */
const addAmountSchema = z.union([z.number().int().nonnegative(), boundRefSchema]);

const addPlayerSchema = z.union([
  z.enum(["you", "opponent", "eventPlayer"]),
  z.strictObject({ ownerOf: boundRefSchema }),
]);

export const addStepSchema = z
  .strictObject({
    kind: z.literal("add"),
    energy: addAmountSchema.optional(),
    power: z
      .array(z.lazy(() => powerSymbolSchema))
      .min(1)
      .optional(),
    universal: addAmountSchema.optional(),
    player: addPlayerSchema.optional(),
    bind: nameSchema.optional(),
  })
  .refine(
    (step) => step.energy !== undefined || step.power !== undefined || step.universal !== undefined,
    "an Add adds Energy, Power or universal Power",
  ) satisfies z.ZodType<StepKinds["add"]>;

export const RESOURCE_STEP_SCHEMAS = [addStepSchema] as const;
