import { z } from "zod";

import {
  BUFF_COUNTER,
  isDynamicAmount,
  isPrintedCostValue,
  KEYWORD_IDS,
  KEYWORDS,
  RESTRICTION_ACTIONS,
  type GrantKeywordStep,
  type ObjectRef,
  type RestrictPlayerStep,
  type StepKinds,
} from "@/lib/sim/engine";

import { dynamicAmountSchema, fixedAmountSchema } from "../amount";
import { costSchema } from "../cost";
import { effectDurationSchema } from "../duration";
import { objectFilterSchema } from "../filter";
import {
  boundRefSchema,
  nameSchema,
  playerExprSchema,
  printedCostValueSchema,
} from "../primitives";

/*
 * Schemas of the status and resource steps (`engine/dsl/steps/status.ts`).
 * Every schema they read is behind `z.lazy`: this module loads while the
 * step ↔ ability ↔ keyword cycle of the schemas is still being evaluated.
 */

export const objectRefSchema = z.union([
  z.literal("self"),
  boundRefSchema,
  z.lazy(() => objectFilterSchema),
]) satisfies z.ZodType<ObjectRef>;

/** Like `fixedAmountSchema`, but a written number may be negative ("give -2 :rb_might:"). */
const signedAmountSchema = z.union([z.number().int(), dynamicAmountSchema]);

const whoseSchema = playerExprSchema;
const counterTypeSchema = nameSchema;
const bind = nameSchema.optional();

const targeted = <K extends string>(kind: K) =>
  z.strictObject({ kind: z.literal(kind), target: objectRefSchema, bind });

export const exhaustStepSchema = targeted("exhaust") satisfies z.ZodType<StepKinds["exhaust"]>;
export const readyStepSchema = targeted("ready") satisfies z.ZodType<StepKinds["ready"]>;
export const stunStepSchema = targeted("stun") satisfies z.ZodType<StepKinds["stun"]>;
export const empowerStepSchema = targeted("empower") satisfies z.ZodType<StepKinds["empower"]>;
export const disempowerStepSchema = targeted("disempower") satisfies z.ZodType<
  StepKinds["disempower"]
>;
export const buffStepSchema = targeted("buff") satisfies z.ZodType<StepKinds["buff"]>;

export const addCounterStepSchema = z.strictObject({
  kind: z.literal("addCounter"),
  target: objectRefSchema,
  // A Buff has its own step and its own limit (427.1.b).
  counter: counterTypeSchema.refine((type) => type !== BUFF_COUNTER, "use the buff step"),
  amount: fixedAmountSchema,
  bind,
}) satisfies z.ZodType<StepKinds["addCounter"]>;

export const removeCounterStepSchema = z.strictObject({
  kind: z.literal("removeCounter"),
  target: objectRefSchema,
  counter: counterTypeSchema.optional(),
  amount: fixedAmountSchema,
  bind,
}) satisfies z.ZodType<StepKinds["removeCounter"]>;

export const spendCounterStepSchema = z.strictObject({
  kind: z.literal("spendCounter"),
  target: objectRefSchema,
  counter: counterTypeSchema.optional(),
  amount: fixedAmountSchema,
  bind,
}) satisfies z.ZodType<StepKinds["spendCounter"]>;

export const gainXpStepSchema = z.strictObject({
  kind: z.literal("gainXp"),
  amount: fixedAmountSchema,
  player: whoseSchema.optional(),
  bind,
}) satisfies z.ZodType<StepKinds["gainXp"]>;

export const spendXpStepSchema = z.strictObject({
  kind: z.literal("spendXp"),
  amount: fixedAmountSchema,
  bind,
}) satisfies z.ZodType<StepKinds["spendXp"]>;

export const channelStepSchema = z.strictObject({
  kind: z.literal("channel"),
  amount: fixedAmountSchema,
  exhausted: z.boolean().optional(),
  player: whoseSchema.optional(),
  bind,
}) satisfies z.ZodType<StepKinds["channel"]>;

export const giveMightStepSchema = z.strictObject({
  kind: z.literal("giveMight"),
  target: objectRefSchema,
  amount: signedAmountSchema,
  duration: effectDurationSchema,
  min: z.number().int().optional(),
  max: z.number().int().optional(),
  bind,
}) satisfies z.ZodType<StepKinds["giveMight"]>;

export const buffBonusStepSchema = z.strictObject({
  kind: z.literal("buffBonus"),
  amount: z.number().int().positive(),
  duration: effectDurationSchema,
}) satisfies z.ZodType<StepKinds["buffBonus"]>;

export const grantKeywordStepSchema = z
  .strictObject({
    kind: z.literal("grantKeyword"),
    target: objectRefSchema,
    keyword: z.enum(KEYWORD_IDS),
    value: z
      .union([
        z.number().int().nonnegative(),
        z.lazy(() => costSchema),
        dynamicAmountSchema,
        printedCostValueSchema,
      ])
      .optional(),
    duration: effectDurationSchema.optional(),
    bind,
  })
  .check((ctx) => {
    // A summing keyword's value is a number or a dynamic amount (807.2, 809.2, 814.2, 823.2, 831.2).
    const step = ctx.value as GrantKeywordStep;
    const value = step.value;
    if (
      KEYWORDS[step.keyword].stacking === "sum" &&
      value !== undefined &&
      typeof value === "object" &&
      !isDynamicAmount(value)
    ) {
      ctx.issues.push({
        code: "custom",
        message: "a summing keyword takes a number, not a cost",
        path: ["value"],
        input: value,
      });
    }
    if (isDynamicAmount(value) && KEYWORDS[step.keyword].stacking !== "sum") {
      ctx.issues.push({
        code: "custom",
        message: "only a summing keyword takes a dynamic value",
        path: ["value"],
        input: value,
      });
    }
    if (isPrintedCostValue(value) && step.keyword !== "repeat" && step.keyword !== "flow") {
      ctx.issues.push({
        code: "custom",
        message: "only [Repeat] and [Flow] take the card's printed cost",
        path: ["value"],
        input: value,
      });
    }
  }) satisfies z.ZodType<StepKinds["grantKeyword"]>;

export const grantKeywordsFromStepSchema = z.strictObject({
  kind: z.literal("grantKeywordsFrom"),
  target: objectRefSchema,
  from: objectRefSchema,
  duration: effectDurationSchema.optional(),
  bind,
}) satisfies z.ZodType<StepKinds["grantKeywordsFrom"]>;

export const raiseMightToStepSchema = z.strictObject({
  kind: z.literal("raiseMightTo"),
  target: objectRefSchema,
  to: objectRefSchema,
  duration: effectDurationSchema,
  bind,
}) satisfies z.ZodType<StepKinds["raiseMightTo"]>;

export const doubleStepSchema = z.strictObject({
  kind: z.literal("double"),
  attribute: z.enum(["might", "shield"]),
  target: objectRefSchema,
  duration: effectDurationSchema,
  bind,
}) satisfies z.ZodType<StepKinds["double"]>;

export const swapMightStepSchema = z.strictObject({
  kind: z.literal("swapMight"),
  target: objectRefSchema,
  duration: effectDurationSchema,
  bind,
}) satisfies z.ZodType<StepKinds["swapMight"]>;

export const restrictPlayerStepSchema = z.strictObject({
  kind: z.literal("restrictPlayer"),
  player: playerExprSchema.optional(),
  action: z.enum(RESTRICTION_ACTIONS),
  duration: effectDurationSchema.optional(),
}) satisfies z.ZodType<RestrictPlayerStep>;

export const STATUS_STEP_SCHEMAS = [
  targeted("kill"),
  targeted("heal"),
  targeted("recall"),
  exhaustStepSchema,
  readyStepSchema,
  stunStepSchema,
  empowerStepSchema,
  disempowerStepSchema,
  buffStepSchema,
  addCounterStepSchema,
  removeCounterStepSchema,
  spendCounterStepSchema,
  gainXpStepSchema,
  spendXpStepSchema,
  channelStepSchema,
  giveMightStepSchema,
  buffBonusStepSchema,
  grantKeywordStepSchema,
  grantKeywordsFromStepSchema,
  raiseMightToStepSchema,
  doubleStepSchema,
  swapMightStepSchema,
  restrictPlayerStepSchema,
] as const;
