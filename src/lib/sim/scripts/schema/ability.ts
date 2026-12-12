import { z } from "zod";

import {
  UNTRIGGERABLE_EVENTS,
  type Ability,
  type AbilityLimit,
  type DelayedAbility,
} from "@/lib/sim/engine";

import { conditionSchema } from "./condition";
import { costSchema } from "./cost";
import { effectSpecSchema } from "./effect";
import { keywordInstanceSchema } from "./keyword";
import { nameSchema } from "./primitives";
import { stepSchema } from "./step";
import { triggerConditionSchema } from "./trigger";

export const abilityLimitSchema = z.strictObject({
  per: z.enum(["turn", "yourTurn"]),
  times: z.number().int().positive(),
}) satisfies z.ZodType<AbilityLimit>;

const abilityZoneSchema = z.enum([
  "board",
  "hand",
  "trash",
  "banishment",
  "championZone",
  "legendZone",
]);

/** The fields every structure shares. */
const base = () => ({
  id: nameSchema,
  limit: abilityLimitSchema.optional(),
  zone: abilityZoneSchema.optional(),
  keywords: z.array(keywordInstanceSchema).min(1).optional(),
});

export const abilitySchema: z.ZodType<Ability> = z.lazy(() =>
  z.discriminatedUnion("kind", [
    z.strictObject({
      ...base(),
      kind: z.literal("passive"),
      condition: conditionSchema.optional(),
      effects: z.array(effectSpecSchema).min(1),
    }),
    z.strictObject({
      ...base(),
      kind: z.literal("replacement"),
      replaces: triggerConditionSchema,
      optional: z.boolean().optional(),
      instead: stepSchema,
    }),
    z.strictObject({
      ...base(),
      kind: z.literal("activated"),
      cost: costSchema,
      alternativeCosts: z.array(costSchema).min(1).optional(),
      condition: conditionSchema.optional(),
      effect: stepSchema,
    }),
    z.strictObject({
      ...base(),
      kind: z.literal("triggered"),
      trigger: triggerConditionSchema.refine(
        (trigger) => !UNTRIGGERABLE_EVENTS.has(trigger.event),
        {
          message: "the engine's own events (cleanup, decisions) do not trigger abilities",
        },
      ),
      optional: z.literal(true).optional(),
      cost: costSchema.optional(),
      effect: stepSchema,
    }),
  ]),
);

export const delayedAbilitySchema: z.ZodType<DelayedAbility> = z.lazy(() =>
  z.strictObject({
    window: z.strictObject({
      duration: z.enum(["thisTurn", "untilEndOfNextTurn", "permanent"]),
      once: z.literal(true).optional(),
    }),
    ability: abilitySchema,
  }),
);
