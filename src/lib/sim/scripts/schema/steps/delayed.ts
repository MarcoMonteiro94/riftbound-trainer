import { z } from "zod";

import type { StepKinds } from "@/lib/sim/engine";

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

export const DELAYED_STEP_SCHEMAS = [linkObjectsStepSchema, readLinkedStepSchema] as const;
