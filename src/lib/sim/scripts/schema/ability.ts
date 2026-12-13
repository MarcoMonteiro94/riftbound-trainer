import { z } from "zod";

import {
  DELAYED_DURATIONS,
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

/**
 * A Delayed Ability (390–393). The engine creates Delayed Triggers (391.2)
 * and Delayed Passives (391.4); a trigger has no cost or limit, and only a
 * trigger ends after it is applied once (`once`).
 */
export const delayedAbilitySchema: z.ZodType<DelayedAbility> = z.lazy(() =>
  z
    .strictObject({
      window: z.strictObject({
        duration: z.enum(DELAYED_DURATIONS),
        once: z.literal(true).optional(),
      }),
      ability: abilitySchema,
    })
    .superRefine(({ window, ability }, ctx) => {
      if (ability.kind !== "triggered" && ability.kind !== "passive") {
        ctx.addIssue({
          code: "custom",
          path: ["ability", "kind"],
          message: "a delayed ability is a triggered or a passive ability",
        });
      }
      if (ability.kind === "triggered" && (ability.cost !== undefined || ability.limit)) {
        ctx.addIssue({
          code: "custom",
          path: ["ability"],
          message: "a delayed trigger has no cost or limit",
        });
      }
      if (window.once && ability.kind !== "triggered") {
        ctx.addIssue({
          code: "custom",
          path: ["window", "once"],
          message: "only a delayed trigger ends after it is applied once",
        });
      }
    }),
);
