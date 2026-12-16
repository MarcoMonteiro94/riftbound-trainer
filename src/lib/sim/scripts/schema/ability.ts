import { z } from "zod";

import {
  BATTLEFIELD_TOKEN_NAMES,
  DELAYED_DURATIONS,
  UNTRIGGERABLE_EVENTS,
  SCRIPT_REPLACEMENT_EVENTS,
  type Ability,
  type AbilityLimit,
  type DelayedAbility,
} from "@/lib/sim/engine";

import { conditionSchema } from "./condition";
import { costSchema } from "./cost";
import { effectSpecSchema } from "./effect";
import { keywordInstanceSchema } from "./keyword";
import { objectFilterSchema, replacementFilterSchema } from "./filter";
import { boundRefSchema, nameSchema } from "./primitives";
import { stepSchema } from "./step";
import { triggerConditionSchema } from "./trigger";

export const abilityLimitSchema = z.strictObject({
  per: z.enum(["turn", "yourTurn"]),
  times: z.number().int().positive(),
  perPlayer: z.literal(true).optional(),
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
    z
      .strictObject({
        ...base(),
        kind: z.literal("replacement"),
        event: z.enum(SCRIPT_REPLACEMENT_EVENTS),
        filter: replacementFilterSchema,
        condition: conditionSchema.optional(),
        mode: z.enum(["as", "instead"]),
        may: z.boolean().optional(),
        replaceWith: z.union([
          z.literal("skip"),
          z
            .array(
              z.union([
                z
                  .strictObject({
                    kind: z.literal("modifyEntry"),
                    exhausted: z.boolean().optional(),
                    destination: z.union([boundRefSchema, replacementFilterSchema]).optional(),
                    addBattlefield: z.enum(BATTLEFIELD_TOKEN_NAMES).optional(),
                  })
                  .refine(
                    (edit) =>
                      edit.exhausted !== undefined ||
                      edit.destination !== undefined ||
                      edit.addBattlefield !== undefined,
                    "Specify readiness, a destination or an added battlefield for the entrance",
                  ),
                z.strictObject({
                  kind: z.literal("modifyPlayToken"),
                  additionalCopies: z.number().int().positive(),
                }),
                stepSchema,
              ]),
            )
            .min(1),
        ]),
      })
      .superRefine((ability, ctx) => {
        if (ability.mode === "as" && ability.replaceWith === "skip") {
          ctx.addIssue({
            code: "custom",
            path: ["replaceWith"],
            message: "Skip replaces the event instead",
          });
        }
        if (
          ability.replaceWith !== "skip" &&
          ability.replaceWith.some(
            (step) =>
              step.kind === "modifyEntry" &&
              (ability.event !== "enterBoard" || ability.mode !== "as"),
          )
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["replaceWith"],
            message: "Modify an entrance with an as replacement",
          });
        }
        if (
          ability.replaceWith !== "skip" &&
          ability.replaceWith.some(
            (step) =>
              step.kind === "modifyPlayToken" &&
              (ability.event !== "playToken" || ability.mode !== "as"),
          )
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["replaceWith"],
            message: "Modify a token play with an as replacement",
          });
        }
        if (ability.may && ability.event === "reveal") {
          ctx.addIssue({
            code: "custom",
            path: ["may"],
            message: "A Reveal replacement must be mandatory",
          });
        }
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
      actor: z.literal("eventPlayer").optional(),
      cost: costSchema.optional(),
      effect: stepSchema,
    }),
  ]),
);

/**
 * Delayed Abilities (390–393). Triggers and replacements may end after one
 * application. A Delayed Trigger has no cost or use limit.
 */
export const delayedAbilitySchema: z.ZodType<DelayedAbility> = z.lazy(() =>
  z
    .strictObject({
      window: z.strictObject({
        duration: z.enum(DELAYED_DURATIONS),
        once: z.literal(true).optional(),
        filter: objectFilterSchema.optional(),
      }),
      ability: abilitySchema,
    })
    .superRefine(({ window, ability }, ctx) => {
      if (
        ability.kind !== "triggered" &&
        ability.kind !== "passive" &&
        ability.kind !== "replacement"
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["ability", "kind"],
          message: "A Delayed Ability must be a Triggered, Passive, or Replacement Ability",
        });
      }
      if (ability.kind === "triggered" && (ability.cost !== undefined || ability.limit)) {
        ctx.addIssue({
          code: "custom",
          path: ["ability"],
          message: "a delayed trigger has no cost or limit",
        });
      }
      if (window.filter !== undefined && !window.once) {
        ctx.addIssue({
          code: "custom",
          path: ["window", "filter"],
          message: "A window filter requires once",
        });
      }
      if (window.filter !== undefined && ability.kind !== "passive") {
        ctx.addIssue({
          code: "custom",
          path: ["window", "filter"],
          message: "Only a Delayed Passive uses a window filter",
        });
      }
    }),
);
