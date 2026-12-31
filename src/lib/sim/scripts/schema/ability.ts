import { z } from "zod";

import {
  BATTLEFIELD_TOKEN_NAMES,
  PLAYABLE_TOKEN_NAMES,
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
  "mainDeck",
]);

const eventNumberEditSchema = z.union([
  z.number().int(),
  z
    .strictObject({
      add: z.number().int().optional(),
      multiply: z.number().int().optional(),
    })
    .refine((edit) => edit.add !== undefined || edit.multiply !== undefined, {
      message: "Specify add or multiply",
    }),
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
        cost: costSchema.optional(),
        paidBy: z.enum(["controller", "affected"]).optional(),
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
                z
                  .strictObject({
                    kind: z.literal("modifyPlayToken"),
                    additionalCopies: z.number().int().positive().optional(),
                    token: z.enum(PLAYABLE_TOKEN_NAMES).optional(),
                    keywords: z.array(keywordInstanceSchema).min(1).optional(),
                  })
                  .refine(
                    (edit) =>
                      edit.additionalCopies !== undefined ||
                      edit.token !== undefined ||
                      edit.keywords !== undefined,
                    "Specify additional copies, a token or keywords for the token play",
                  ),
                z
                  .strictObject({
                    kind: z.literal("modifyEvent"),
                    damageAmount: eventNumberEditSchema.optional(),
                    points: eventNumberEditSchema.optional(),
                    mightAmount: eventNumberEditSchema.optional(),
                    destination: z.enum(["hand", "trash", "banishment"]).optional(),
                    extraExhaustedRunes: eventNumberEditSchema.optional(),
                  })
                  .refine(
                    (edit) =>
                      edit.damageAmount !== undefined ||
                      edit.points !== undefined ||
                      edit.mightAmount !== undefined ||
                      edit.destination !== undefined ||
                      edit.extraExhaustedRunes !== undefined,
                    "Specify a damage, points, Might, destination or channel edit for the event",
                  ),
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
        if (ability.cost !== undefined && ability.may !== true) {
          ctx.addIssue({
            code: "custom",
            path: ["cost"],
            message: "A replacement cost needs an optional (may) replacement",
          });
        }
        if (ability.paidBy !== undefined && ability.cost === undefined) {
          ctx.addIssue({
            code: "custom",
            path: ["paidBy"],
            message: "paidBy needs a cost",
          });
        }
        if (ability.replaceWith !== "skip") {
          for (const step of ability.replaceWith) {
            if (step.kind !== "modifyEvent") continue;
            if (step.damageAmount !== undefined && ability.event !== "dealDamage") {
              ctx.addIssue({
                code: "custom",
                path: ["replaceWith"],
                message: "damageAmount edits a dealDamage event",
              });
            }
            if (step.points !== undefined && ability.event !== "wouldScore") {
              ctx.addIssue({
                code: "custom",
                path: ["replaceWith"],
                message: "points edits a wouldScore event",
              });
            }
            if (step.mightAmount !== undefined && ability.event !== "wouldGiveMight") {
              ctx.addIssue({
                code: "custom",
                path: ["replaceWith"],
                message: "mightAmount edits a wouldGiveMight event",
              });
            }
            if (
              step.destination !== undefined &&
              ability.event !== "wouldDraw" &&
              ability.event !== "wouldGoToTrash"
            ) {
              ctx.addIssue({
                code: "custom",
                path: ["replaceWith"],
                message: "destination edits a wouldDraw or wouldGoToTrash event",
              });
            }
            if (step.destination === "hand" && ability.event !== "wouldDraw") {
              ctx.addIssue({
                code: "custom",
                path: ["replaceWith"],
                message: "Only a wouldDraw event goes to the hand",
              });
            }
            if (step.destination === "banishment" && ability.event !== "wouldGoToTrash") {
              ctx.addIssue({
                code: "custom",
                path: ["replaceWith"],
                message: "Only a wouldGoToTrash event goes to Banishment",
              });
            }
            if (step.extraExhaustedRunes !== undefined && ability.event !== "channelRunes") {
              ctx.addIssue({
                code: "custom",
                path: ["replaceWith"],
                message: "extraExhaustedRunes edits a channelRunes event",
              });
            }
          }
        }
      }),
    z.strictObject({
      ...base(),
      kind: z.literal("activated"),
      cost: costSchema,
      alternativeCosts: z.array(costSchema).min(1).optional(),
      condition: conditionSchema.optional(),
      anyPlayer: z.literal(true).optional(),
      effect: stepSchema,
    }),
    z.strictObject({
      ...base(),
      kind: z.literal("triggered"),
      trigger: triggerConditionSchema.refine(
        (trigger) => !UNTRIGGERABLE_EVENTS.has(trigger.event) && trigger.event !== "cardResolved",
        {
          message:
            "the engine's own events (cleanup, decisions, cardResolved) do not trigger abilities",
        },
      ),
      optional: z.literal(true).optional(),
      actor: z.literal("eventPlayer").optional(),
      cost: costSchema.optional(),
      printedLine: z.number().int().nonnegative().optional(),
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
          message: `A Delayed ${ability.kind} ability is not modelled: only Triggered, Passive and Replacement are supported (391.1)`,
        });
      }
      if (ability.kind === "triggered" && ability.cost !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["ability"],
          message: "A Delayed Trigger with a cost is not modelled (391.2)",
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
