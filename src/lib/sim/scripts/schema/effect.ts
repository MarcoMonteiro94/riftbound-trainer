import { z } from "zod";

import { CARD_TYPES, RESTRICTION_ACTIONS, type EffectOp, type EffectSpec } from "@/lib/sim/engine";

import { costSchema, powerSymbolSchema } from "./cost";
import { durationSchema } from "./duration";
import { dynamicAmountSchema, fixedAmountSchema } from "./amount";
import { objectFilterSchema } from "./filter";
import { keywordIdSchema, keywordInstanceSchema } from "./keyword";
import { boundRefSchema, nameSchema } from "./primitives";
import { abilitySchema } from "./ability";
import { gameEventKindSchema } from "./trigger";

/** An Energy and Power cost of a cost modifier (`PoolCostExpr`). */
const poolCostSchema = z.strictObject({
  energy: z.number().int().nonnegative().optional(),
  power: z.array(powerSymbolSchema).min(1).optional(),
});

/** A discount amount: a positive fixed number or a dynamic amount read when paid. */
const discountAmountSchema = z.union([z.number().int().positive(), dynamicAmountSchema]);

/** 356: the cost modifiers (`CostModifierFields`); at least one. */
const modifyCostSchema = z
  .strictObject({
    kind: z.literal("modifyCost"),
    appliesTo: z.enum(["equip", "activated", "repeat", "optionalAdditional", "any"]).optional(),
    abilityKeyword: keywordIdSchema.optional(),
    onlyCards: objectFilterSchema.optional(),
    firstPlayedThisTurn: objectFilterSchema.optional(),
    playedHere: z.literal(true).optional(),
    firstPlayedHereThisTurn: z.literal(true).optional(),
    onOwnTurn: z.literal(true).optional(),
    choosesSource: z.literal(true).optional(),
    choosesTarget: objectFilterSchema.optional(),
    sourceType: z.enum(["spell", "ability"]).optional(),
    discountByEquipTargetMight: z.literal(true).optional(),
    energy: z.number().int().optional(),
    power: z.array(powerSymbolSchema).min(1).optional(),
    ignoreDeflect: z.literal(true).optional(),
    replaceBase: poolCostSchema.optional(),
    ignore: z
      .strictObject({
        energy: z.literal(true).optional(),
        power: z.literal(true).optional(),
        all: z.literal(true).optional(),
      })
      .refine((ignore) => Object.keys(ignore).length > 0, {
        message: "ignore names at least one cost",
      })
      .optional(),
    additional: z
      .strictObject({
        cost: z.lazy(() => costSchema),
        optional: z.boolean(),
        toSourceBattlefield: z.literal(true).optional(),
        discount: z
          .strictObject({ energy: z.number().int().positive().optional() })
          .refine((discount) => discount.energy !== undefined, "discount needs energy")
          .optional(),
      })
      .refine((additional) => !additional.toSourceBattlefield || additional.optional, {
        message: "toSourceBattlefield needs an optional additional cost",
      })
      .refine((additional) => additional.discount === undefined || additional.optional, {
        message: "a conditional discount needs an optional additional cost",
      })
      .optional(),
    increase: poolCostSchema.optional(),
    discount: z
      .strictObject({
        component: z.enum(["energy", "power", "either"]).optional(),
        amount: discountAmountSchema,
        min: z.union([z.number().int().nonnegative(), dynamicAmountSchema]).optional(),
      })
      .optional(),
    setTotal: poolCostSchema.optional(),
  })
  .refine((op) => Object.keys(op).some((key) => key !== "kind" && key !== "appliesTo"), {
    message: "modifyCost needs at least one modifier",
  })
  .refine((op) => !op.discountByEquipTargetMight || op.appliesTo === "equip", {
    message: "The target's Might can discount only an Equip cost",
  })
  .refine(
    (op) =>
      op.firstPlayedThisTurn === undefined ||
      op.appliesTo === undefined ||
      op.appliesTo === "activated" ||
      op.appliesTo === "equip",
    {
      message: "firstPlayedThisTurn applies to playing a card or an activated/equip ability",
    },
  )
  .refine(
    (op) =>
      op.abilityKeyword === undefined || op.appliesTo === "activated" || op.appliesTo === "equip",
    {
      message: "abilityKeyword narrows an activated or equip ability",
    },
  );

export const effectOpSchema: z.ZodType<EffectOp> = z.lazy(() =>
  z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("setBaseMight"), value: fixedAmountSchema }),
    z.strictObject({
      kind: z.literal("modifyMight"),
      amount: z.union([z.number().int(), dynamicAmountSchema]),
      min: z.number().int().optional(),
      max: z.number().int().optional(),
    }),
    z.strictObject({
      kind: z.literal("grantKeyword"),
      keyword: keywordInstanceSchema,
      onlyIfMissing: z.literal(true).optional(),
    }),
    z.strictObject({ kind: z.literal("removeKeyword"), keyword: keywordIdSchema }),
    z.strictObject({ kind: z.literal("grantTag"), tag: z.string().trim().min(1) }),
    z.strictObject({ kind: z.literal("removeTag"), tag: z.string().trim().min(1) }),
    z.strictObject({ kind: z.literal("grantAbility"), ability: z.lazy(() => abilitySchema) }),
    z.strictObject({
      kind: z.literal("grantActivatedAbilities"),
      from: objectFilterSchema,
      exhaust: z.literal(true).optional(),
    }),
    modifyCostSchema,
    z.strictObject({
      kind: z.literal("permission"),
      fromZone: z.enum(["hand", "trash", "mainDeck", "banishment"]).optional(),
      toLocation: z.enum(["here", "battlefield", "base"]).optional(),
      openOnly: z.literal(true).optional(),
      occupiedBy: z.enum(["friendly", "enemy"]).optional(),
      occupiedByUnits: z.enum(["friendly", "enemy"]).optional(),
      battlefieldContains: objectFilterSchema.optional(),
      conqueredThisTurn: z.literal(true).optional(),
      attackingBattlefield: z.literal(true).optional(),
      only: z.literal(true).optional(),
      timing: z.enum(["action", "reaction"]).optional(),
      types: z.array(z.enum(CARD_TYPES)).min(1).optional(),
      locationOfPaidCost: nameSchema.optional(),
    }),
    z.strictObject({
      kind: z.literal("untargetable"),
      by: z.literal("enemy").optional(),
      sourceType: z.enum(["spell", "ability"]).optional(),
    }),
    z.strictObject({
      kind: z.literal("restriction"),
      action: z.enum(RESTRICTION_ACTIONS),
      at: z.literal("here").optional(),
      by: z.enum(["enemy", "controller"]).optional(),
      namedCard: z.literal(true).optional(),
      sourceType: z.enum(["spell", "ability", "spellOrAbility"]).optional(),
    }),
    z.strictObject({ kind: z.literal("ignoreTank"), at: z.literal("here").optional() }),
    z.strictObject({
      kind: z.literal("suppressTrigger"),
      keyword: keywordIdSchema.optional(),
      at: z.literal("here").optional(),
    }),
    z.strictObject({ kind: z.literal("assignedLast") }),
    z.strictObject({ kind: z.literal("equateScoreMethods") }),
    z.strictObject({ kind: z.literal("anyDamageKills") }),
    // 714.1: Bonus Damage is a positive value.
    z.strictObject({ kind: z.literal("seeFacedown") }),
    z.strictObject({
      kind: z.literal("bonusDamage"),
      amount: z.number().int().positive(),
      sourceKind: z.literal("gearAbility").optional(),
    }),
    // 703: an additional positive Might on each Buff.
    z.strictObject({ kind: z.literal("buffBonus"), amount: z.number().int().positive() }),
    // 315.3.b: the most runes a player channels in their Channel Phase.
    z.strictObject({ kind: z.literal("channelLimit"), amount: z.number().int().nonnegative() }),
    z
      .strictObject({
        kind: z.literal("additionalTrigger"),
        event: gameEventKindSchema.optional(),
        keyword: keywordIdSchema.optional(),
        method: z.enum(["conquer", "hold"]).optional(),
        at: z.literal("here").optional(),
        amount: z.number().int().positive().optional(),
      })
      .refine(
        (op) => (op.event === undefined) !== (op.keyword === undefined),
        "additionalTrigger needs either event or keyword",
      ),
    z
      .strictObject({
        kind: z.literal("bonusAdd"),
        source: objectFilterSchema,
        energy: z.number().int().positive().optional(),
        power: z.array(powerSymbolSchema).min(1).optional(),
      })
      .refine(
        (op) => op.energy !== undefined || op.power !== undefined,
        "bonusAdd needs energy or power",
      ),
    z.strictObject({ kind: z.literal("hideLimit"), amount: z.number().int().positive() }),
    z
      .strictObject({
        kind: z.literal("hideCost"),
        ignore: z.literal(true).optional(),
        alternative: poolCostSchema.optional(),
      })
      .refine(
        (op) =>
          op.ignore === true ||
          (op.alternative !== undefined &&
            (op.alternative.energy !== undefined || op.alternative.power !== undefined)),
        "hideCost needs ignore or an alternative cost",
      ),
    z.strictObject({ kind: z.literal("skipPhase"), phase: z.literal("draw") }),
    z.strictObject({ kind: z.literal("replaceTrash") }),
    z.strictObject({ kind: z.literal("victoryScore"), amount: z.number().int().positive() }),
    z
      .strictObject({
        kind: z.literal("standardMoveCost"),
        perAdditionalUnit: poolCostSchema.optional(),
        flat: poolCostSchema.optional(),
        at: z.literal("here").optional(),
      })
      .refine(
        (op) =>
          (op.perAdditionalUnit !== undefined &&
            (op.perAdditionalUnit.energy !== undefined ||
              op.perAdditionalUnit.power !== undefined)) ||
          (op.flat !== undefined && (op.flat.energy !== undefined || op.flat.power !== undefined)),
        "standardMoveCost needs a per-unit or flat cost",
      ),
  ]),
);

export const effectSpecSchema: z.ZodType<EffectSpec> = z.lazy(() =>
  z.strictObject({
    affects: z.union([
      z.literal("self"),
      boundRefSchema,
      z.strictObject({ player: z.enum(["you", "opponent"]) }),
      objectFilterSchema,
    ]),
    op: effectOpSchema,
    duration: durationSchema,
  }),
);
