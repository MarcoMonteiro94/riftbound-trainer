import { z } from "zod";

import type { StepKinds } from "@/lib/sim/engine";

/* Schema of the Additional Turn step (`engine/dsl/steps/turns.ts`, 734–738). */

export const takeExtraTurnStepSchema = z.strictObject({
  kind: z.literal("takeExtraTurn"),
  who: z.enum(["you", "opponent"]).optional(),
}) satisfies z.ZodType<StepKinds["takeExtraTurn"]>;

export const TURN_STEP_SCHEMAS = [takeExtraTurnStepSchema] as const;
