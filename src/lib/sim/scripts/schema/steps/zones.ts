import { z } from "zod";

import type {
  BanishStep,
  BurnStep,
  ChooseFromLookedStep,
  DiscardStep,
  DrawStep,
  LookStep,
  MoveLookedStep,
  ObjectRef,
  PredictStep,
  PutInTrashStep,
  PutOnDeckStep,
  RecycleStep,
  ReturnToHandStep,
  RevealStep,
  RevealTopRuneStep,
  RevealUntilStep,
} from "@/lib/sim/engine";

import { amountSchema } from "../amount";
import { objectFilterSchema } from "../filter";
import { boundRefSchema, nameSchema, playerExprSchema } from "../primitives";
import { targetCountSchema } from "./targets";

const whoSchema = playerExprSchema;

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
    allHand: z.literal(true).optional(),
    bind,
  })
  .refine(
    (step) =>
      [step.target, step.amount, step.allHand].filter((part) => part !== undefined).length === 1,
    "discard needs exactly one of an amount, a target or allHand",
  )
  .refine(
    (step) => step.allHand !== true || (step.filter === undefined && step.random === undefined),
    "discarding the whole hand takes no filter or random",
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
  bindLocation: nameSchema.optional(),
  bindLocations: nameSchema.optional(),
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

const revealTopRuneSchema = z.strictObject({
  kind: z.literal("revealTopRune"),
  who: whoSchema.optional(),
  bind,
}) satisfies z.ZodType<RevealTopRuneStep>;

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

const chooseFromLookedSchema = z.strictObject({
  kind: z.literal("chooseFromLooked"),
  from: boundRefSchema.optional(),
  who: whoSchema.optional(),
  chooser: whoSchema.optional(),
  filter: z.lazy(() => objectFilterSchema).optional(),
  count: targetCountSchema.optional(),
  action: z.enum(["play", "draw"]).optional(),
  bind: nameSchema,
}) satisfies z.ZodType<ChooseFromLookedStep>;

const moveLookedSchema = z.strictObject({
  kind: z.literal("moveLooked"),
  target: objectRefSchema,
  to: z.enum(["hand", "top", "bottom", "trash"]),
  reveal: z.literal(true).optional(),
  bind,
}) satisfies z.ZodType<MoveLookedStep>;

const putOnDeckSchema = z.strictObject({
  kind: z.literal("putOnDeck"),
  target: objectRefSchema,
  amount: amount.optional(),
  position: z.enum(["top", "bottom", "chosen"]).optional(),
  chooser: whoSchema.optional(),
  bind,
}) satisfies z.ZodType<PutOnDeckStep>;

const putInTrashSchema = z.strictObject({
  kind: z.literal("putInTrash"),
  target: objectRefSchema,
  amount: amount.optional(),
  bind,
}) satisfies z.ZodType<PutInTrashStep>;

const revealUntilSchema = z.strictObject({
  kind: z.literal("revealUntil"),
  who: whoSchema.optional(),
  filter: z.lazy(() => objectFilterSchema),
  rest: z.enum(["leave", "recycle", "shuffle", "trash"]).optional(),
  bind,
}) satisfies z.ZodType<RevealUntilStep>;

/** The zone step schemas (#49), appended to `ACTION_STEP_SCHEMAS`. */
export const ZONE_STEP_SCHEMAS = [
  drawSchema,
  discardSchema,
  recycleSchema,
  banishSchema,
  returnToHandSchema,
  revealSchema,
  lookSchema,
  revealTopRuneSchema,
  predictSchema,
  burnSchema,
  chooseFromLookedSchema,
  moveLookedSchema,
  putOnDeckSchema,
  putInTrashSchema,
  revealUntilSchema,
] as const;
