import { z } from "zod";

import { DELAYED_DURATIONS, SCRIPT_REPLACEMENT_EVENTS, type StepKinds } from "@/lib/sim/engine";

import { objectFilterSchema } from "../filter";
import { boundRefSchema, nameSchema } from "../primitives";

/*
 * Schemas of the Linked Ability steps (`engine/dsl/delayed.ts`, 394–398):
 * record what an ability affected, and read it back from another ability of
 * the same card.
 */

export const linkObjectsStepSchema = z.strictObject({
  kind: z.literal("linkObjects"),
  linkId: nameSchema,
  target: boundRefSchema,
}) satisfies z.ZodType<StepKinds["linkObjects"]>;

export const readLinkedStepSchema = z.strictObject({
  kind: z.literal("readLinked"),
  linkId: nameSchema,
  bind: nameSchema,
}) satisfies z.ZodType<StepKinds["readLinked"]>;

export const skipStepSchema = z.strictObject({
  kind: z.literal("skip"),
  event: z.lazy(() => z.enum(SCRIPT_REPLACEMENT_EVENTS)),
  filter: objectFilterSchema,
  window: z.strictObject({
    duration: z.lazy(() => z.enum(DELAYED_DURATIONS)),
    once: z.literal(true).optional(),
  }),
}) satisfies z.ZodType<StepKinds["skip"]>;

export const DELAYED_STEP_SCHEMAS = [
  linkObjectsStepSchema,
  readLinkedStepSchema,
  skipStepSchema,
] as const;
