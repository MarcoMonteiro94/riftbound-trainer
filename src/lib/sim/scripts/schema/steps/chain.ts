import { z } from "zod";

import type { StepKinds } from "@/lib/sim/engine";

import { costSchema } from "../cost";
import { boundRefSchema, nameSchema, playerExprSchema } from "../primitives";

/*
 * Schemas of the steps on chain items (`engine/dsl/steps/chain.ts`): Counter
 * (426) and making new choices (750–755). Both act on an item chosen as a
 * target (`{ bound }` of a `choose`).
 */

export const counterStepSchema = z.strictObject({
  kind: z.literal("counter"),
  target: boundRefSchema,
  destination: z.enum(["hand", "trash", "banish"]).optional(),
  unlessPays: z.lazy(() => costSchema).optional(),
  bind: nameSchema.optional(),
}) satisfies z.ZodType<StepKinds["counter"]>;

export const playAgainStepSchema = z.strictObject({
  kind: z.literal("playAgain"),
  player: playerExprSchema.optional(),
  cost: z.lazy(() => costSchema).optional(),
}) satisfies z.ZodType<StepKinds["playAgain"]>;

export const newChoicesStepSchema = z.strictObject({
  kind: z.literal("newChoices"),
  target: boundRefSchema,
  bind: nameSchema.optional(),
}) satisfies z.ZodType<StepKinds["newChoices"]>;

export const CHAIN_STEP_SCHEMAS = [
  counterStepSchema,
  playAgainStepSchema,
  newChoicesStepSchema,
] as const;
