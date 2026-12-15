import { z } from "zod";

import type { StepKinds } from "@/lib/sim/engine";

import { durationSchema } from "../duration";
import { objectFilterSchema } from "../filter";
import { boundRefSchema, nameSchema } from "../primitives";
import { targetCountSchema } from "./targets";

const whoSchema = z.union([
  z.enum(["you", "opponent", "eventPlayer"]),
  z.strictObject({ ownerOf: boundRefSchema }),
  z.strictObject({ boundPlayer: boundRefSchema }),
]);

export const choosePlayerStepSchema = z.strictObject({
  kind: z.literal("choosePlayer"),
  among: z.enum(["opponent", "you", "any"]).optional(),
  bind: nameSchema,
}) satisfies z.ZodType<StepKinds["choosePlayer"]>;

export const revealHandStepSchema = z.strictObject({
  kind: z.literal("revealHand"),
  who: whoSchema.optional(),
  bind: nameSchema.optional(),
}) satisfies z.ZodType<StepKinds["revealHand"]>;

export const chooseFromHandStepSchema = z.strictObject({
  kind: z.literal("chooseFromHand"),
  who: whoSchema.optional(),
  chooser: whoSchema.optional(),
  filter: z.lazy(() => objectFilterSchema).optional(),
  count: targetCountSchema.optional(),
  bind: nameSchema,
}) satisfies z.ZodType<StepKinds["chooseFromHand"]>;

export const seeFacedownStepSchema = z.strictObject({
  kind: z.literal("seeFacedown"),
  duration: durationSchema,
  bind: nameSchema.optional(),
}) satisfies z.ZodType<StepKinds["seeFacedown"]>;

export const HIDDEN_STEP_SCHEMAS = [
  choosePlayerStepSchema,
  revealHandStepSchema,
  chooseFromHandStepSchema,
  seeFacedownStepSchema,
] as const;
