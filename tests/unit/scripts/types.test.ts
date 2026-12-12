import { describe, expectTypeOf, it } from "vitest";
import type { z } from "zod";

import type {
  Ability,
  AbilityLimit,
  Amount,
  BoundRef,
  Condition,
  CostExpr,
  DelayedAbility,
  Duration,
  EffectOp,
  EffectSpec,
  KeywordId,
  KeywordInstance,
  NumberComparison,
  ObjectFilter,
  PowerSymbol,
  Step,
  TriggerCondition,
} from "@/lib/sim/engine";
import type {
  abilityLimitSchema,
  abilitySchema,
  amountSchema,
  boundRefSchema,
  conditionSchema,
  costSchema,
  delayedAbilitySchema,
  durationSchema,
  effectOpSchema,
  effectSpecSchema,
  keywordIdSchema,
  keywordInstanceSchema,
  numberComparisonSchema,
  objectFilterSchema,
  powerSymbolSchema,
  stepSchema,
  triggerConditionSchema,
} from "@/lib/sim/scripts";

describe("z.infer of each schema is assignable to its engine type", () => {
  it("holds for every schema", () => {
    expectTypeOf<z.infer<typeof abilitySchema>>().toExtend<Ability>();
    expectTypeOf<z.infer<typeof delayedAbilitySchema>>().toExtend<DelayedAbility>();
    expectTypeOf<z.infer<typeof abilityLimitSchema>>().toExtend<AbilityLimit>();
    expectTypeOf<z.infer<typeof stepSchema>>().toExtend<Step>();
    expectTypeOf<z.infer<typeof amountSchema>>().toExtend<Amount>();
    expectTypeOf<z.infer<typeof numberComparisonSchema>>().toExtend<NumberComparison>();
    expectTypeOf<z.infer<typeof boundRefSchema>>().toExtend<BoundRef>();
    expectTypeOf<z.infer<typeof conditionSchema>>().toExtend<Condition>();
    expectTypeOf<z.infer<typeof costSchema>>().toExtend<CostExpr>();
    expectTypeOf<z.infer<typeof powerSymbolSchema>>().toExtend<PowerSymbol>();
    expectTypeOf<z.infer<typeof durationSchema>>().toExtend<Duration>();
    expectTypeOf<z.infer<typeof effectOpSchema>>().toExtend<EffectOp>();
    expectTypeOf<z.infer<typeof effectSpecSchema>>().toExtend<EffectSpec>();
    expectTypeOf<z.infer<typeof keywordIdSchema>>().toExtend<KeywordId>();
    expectTypeOf<z.infer<typeof keywordInstanceSchema>>().toExtend<KeywordInstance>();
    expectTypeOf<z.infer<typeof objectFilterSchema>>().toExtend<ObjectFilter>();
    expectTypeOf<z.infer<typeof triggerConditionSchema>>().toExtend<TriggerCondition>();
  });
});
