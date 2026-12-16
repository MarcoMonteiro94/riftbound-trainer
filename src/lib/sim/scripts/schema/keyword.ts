import { z } from "zod";

import {
  isDynamicAmount,
  isPrintedCostValue,
  KEYWORD_IDS,
  KEYWORDS,
  type KeywordId,
  type CostExpr,
  type KeywordInstance,
  type ShowOffSpec,
} from "@/lib/sim/engine";

import { dynamicAmountSchema } from "./amount";
import { abilitySchema } from "./ability";
import { costSchema } from "./cost";
import { objectFilterSchema } from "./filter";
import { printedCostValueSchema } from "./primitives";

/** 832.1.c: what a [Show Off] reveals or picks. */
export const showOffSpecSchema = z.strictObject({
  // The engine adds the zones (hand and board) and "friendly": the filter names neither.
  filter: objectFilterSchema.refine(
    (filter) => filter.zone === undefined && filter.controller === undefined,
    {
      message:
        "A [Show Off] filter names neither a zone nor a controller: it is the hand and the friendly board",
    },
  ),
  count: z.number().int().positive(),
  distinctNames: z.literal(true).optional(),
}) satisfies z.ZodType<ShowOffSpec>;

export const keywordIdSchema = z.enum(KEYWORD_IDS) satisfies z.ZodType<KeywordId>;

export const keywordInstanceSchema: z.ZodType<KeywordInstance> = z.lazy(() =>
  z
    .strictObject({
      id: keywordIdSchema,
      value: z
        .union([
          z.number().int().nonnegative(),
          costSchema,
          dynamicAmountSchema,
          printedCostValueSchema,
        ])
        .optional(),
      ability: abilitySchema.optional(),
      alternativeCosts: z.array(costSchema).min(1).optional(),
      showOff: showOffSpecSchema.optional(),
    })
    .refine(
      // A summing keyword's value is a number or a dynamic amount (807.2, 809.2, 814.2, 823.2, 831.2).
      (keyword) =>
        KEYWORDS[keyword.id].stacking !== "sum" ||
        typeof keyword.value !== "object" ||
        isDynamicAmount(keyword.value),
      { message: "a summing keyword takes a number, not a cost", path: ["value"] },
    )
    .refine(
      (keyword) => !isDynamicAmount(keyword.value) || KEYWORDS[keyword.id].stacking === "sum",
      {
        message: "only a summing keyword takes a dynamic value",
        path: ["value"],
      },
    )
    .refine(
      (keyword) =>
        !isPrintedCostValue(keyword.value) || keyword.id === "repeat" || keyword.id === "flow",
      {
        message: "only [Repeat] and [Flow] take the card's printed cost",
        path: ["value"],
      },
    )
    .refine(
      (keyword) => KEYWORDS[keyword.id].class !== "dependent" || keyword.ability !== undefined,
      {
        message: "A dependent keyword needs an ability",
        path: ["ability"],
      },
    )
    .refine((keyword) => keyword.id !== "level" || typeof keyword.value === "number", {
      message: "[Level] needs an XP threshold",
      path: ["value"],
    })
    .refine(
      (keyword) =>
        keyword.id !== "equip" ||
        (typeof keyword.value === "object" && !isDynamicAmount(keyword.value)),
      { message: "Equip needs a cost", path: ["value"] },
    )
    .refine(
      (keyword) =>
        keyword.id !== "empower" ||
        (typeof keyword.value === "object" && !isDynamicAmount(keyword.value)),
      { message: "[Empower] needs a cost", path: ["value"] },
    )
    .refine(
      (keyword) =>
        keyword.alternativeCosts === undefined ||
        keyword.id === "empower" ||
        keyword.id === "equip",
      {
        message: "Only [Empower] and [Equip] take alternative costs here",
        path: ["alternativeCosts"],
      },
    )
    .refine(
      // 808.1.c: "[Deathknell] — [Effect]": the effect is a triggered ability.
      (keyword) => keyword.id !== "deathknell" || keyword.ability?.kind === "triggered",
      { message: "[Deathknell] needs a triggered ability with its effect", path: ["ability"] },
    )
    .refine(
      // 805.1.b: [Accelerate] always costs [1][C]; it carries no cost of its own.
      (keyword) => keyword.id !== "accelerate" || keyword.value === undefined,
      { message: "[Accelerate] takes no value: its cost is {1}[C] (805.1.b)", path: ["value"] },
    )
    .refine(
      // 820.1.d: "[Repeat] [Cost]": an additional cost of Energy/Power or objects.
      (keyword) =>
        keyword.id !== "repeat" ||
        (typeof keyword.value === "object" &&
          (isPrintedCostValue(keyword.value) ||
            (!isDynamicAmount(keyword.value) && isRepeatCost(keyword.value)))),
      { message: "[Repeat] needs an additional cost", path: ["value"] },
    )
    .refine(
      (keyword) =>
        keyword.id !== "flow" ||
        (typeof keyword.value === "object" &&
          (isPrintedCostValue(keyword.value) ||
            (!isDynamicAmount(keyword.value) &&
              Object.entries(keyword.value as Record<string, unknown>).every(
                ([key, part]) => part === undefined || key === "energy" || key === "power",
              )))),
      { message: "[Flow] needs a cost of Energy and Power", path: ["value"] },
    )
    .refine((keyword) => (keyword.id === "showOff") === (keyword.showOff !== undefined), {
      message: "[Show Off] needs what it reveals or picks, and only it takes one",
      path: ["showOff"],
    }),
);

const REPEAT_COST_KEYS = [
  "energy",
  "power",
  "spendXp",
  "discard",
  "kill",
  "exhaust",
  "recycle",
  "returnToHand",
  "spendBuff",
] as const;

/** A [Repeat] cost is a non-empty additional cost: Energy/Power, cards, objects, XP or buffs. */
function isRepeatCost(cost: CostExpr): boolean {
  const record = cost as Record<string, unknown>;
  const keys = Object.keys(record).filter((key) => record[key] !== undefined);
  return (
    keys.length > 0 && keys.every((key) => (REPEAT_COST_KEYS as readonly string[]).includes(key))
  );
}
