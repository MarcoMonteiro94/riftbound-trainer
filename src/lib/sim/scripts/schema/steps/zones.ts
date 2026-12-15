import { z } from "zod";

import type {
  BanishStep,
  BurnStep,
  DiscardStep,
  DrawStep,
  LookStep,
  ObjectRef,
  PredictStep,
  RecycleStep,
  ReturnToHandStep,
  RevealStep,
} from "@/lib/sim/engine";

import { amountSchema } from "../amount";
import { objectFilterSchema } from "../filter";
import { boundRefSchema, nameSchema } from "../primitives";

const whoSchema = z.union([
  z.enum(["you", "opponent", "eventPlayer"]),
  z.strictObject({ ownerOf: boundRefSchema }),
  z.strictObject({ boundPlayer: boundRefSchema }),
]);

/*
 * Schemas of the zone steps (`engine/dsl/steps/zones.ts`). Every schema they
 * read is behind `z.lazy`, like `status.ts`: this module loads inside the
 * step ↔ ability ↔ keyword cycle of the schemas.
 */

const objectRefSchema = z.union([
  z.literal("self"),
  boundRefSchema,
  z.lazy(() => objectFilterSchema),
]) satisfies z.ZodType<ObjectRef>;

const amount = z.lazy(() => amountSchema);

const bind = nameSchema.optional();

const drawSchema = z.strictObject({
  kind: z.literal("draw"),
  who: whoSchema.optional(),
  amount,
  bind,
}) satisfies z.ZodType<DrawStep>;

const discardSchema = z
  .strictObject({
    kind: z.literal("discard"),
    who: whoSchema.optional(),
    amount: amount.optional(),
    filter: z.lazy(() => objectFilterSchema).optional(),
    random: z.boolean().optional(),
    target: objectRefSchema.optional(),
    bind,
  })
  .refine(
    (step) => (step.target === undefined) !== (step.amount === undefined),
    "discard needs either an amount or a target",
  ) satisfies z.ZodType<DiscardStep>;

const recycleSchema = z.strictObject({
  kind: z.literal("recycle"),
  target: objectRefSchema,
  amount: amount.optional(),
  bind,
}) satisfies z.ZodType<RecycleStep>;

const banishSchema = z.strictObject({
  kind: z.literal("banish"),
  target: objectRefSchema,
  amount: amount.optional(),
  bind,
}) satisfies z.ZodType<BanishStep>;

const returnToHandSchema = z.strictObject({
  kind: z.literal("returnToHand"),
  target: objectRefSchema,
  amount: amount.optional(),
  bind,
}) satisfies z.ZodType<ReturnToHandStep>;

const revealSchema = z
  .strictObject({
    kind: z.literal("reveal"),
    who: whoSchema.optional(),
    amount: amount.optional(),
    target: objectRefSchema.optional(),
    bind,
  })
  .refine(
    (step) => (step.amount === undefined) !== (step.target === undefined),
    "reveal needs either a target or an amount",
  ) satisfies z.ZodType<RevealStep>;

const lookSchema = z.strictObject({
  kind: z.literal("look"),
  who: whoSchema.optional(),
  amount,
  bind,
}) satisfies z.ZodType<LookStep>;

const predictSchema = z.strictObject({
  kind: z.literal("predict"),
  amount,
  bind,
}) satisfies z.ZodType<PredictStep>;

const burnSchema = z.strictObject({
  kind: z.literal("burn"),
  who: whoSchema.optional(),
  amount,
  bind,
}) satisfies z.ZodType<BurnStep>;

/** The zone step schemas (#49), appended to `ACTION_STEP_SCHEMAS`. */
export const ZONE_STEP_SCHEMAS = [
  drawSchema,
  discardSchema,
  recycleSchema,
  banishSchema,
  returnToHandSchema,
  revealSchema,
  lookSchema,
  predictSchema,
  burnSchema,
] as const;
