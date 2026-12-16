/**
 * Keywords (805–832) and the keyword instances a card or ability carries.
 */

import type { Ability } from "./ability";
import type { DynamicAmount } from "./amount";
import type { CostExpr } from "./cost";
import type { ObjectFilter } from "./filter";

/** The 28 keywords of the Core Rules, in rule order (805–832). */
export const KEYWORD_IDS = [
  "accelerate", // 805
  "action", // 806
  "assault", // 807
  "deathknell", // 808
  "deflect", // 809
  "ganking", // 810
  "hidden", // 811
  "legion", // 812
  "reaction", // 813
  "shield", // 814
  "tank", // 815
  "temporary", // 816
  "vision", // 817
  "equip", // 818
  "quickDraw", // 819
  "repeat", // 820
  "weaponmaster", // 821
  "ambush", // 822
  "hunt", // 823
  "level", // 824
  "unique", // 825
  "backline", // 826
  "empower", // 827
  "empowered", // 828
  "flow", // 829
  "deploy", // 830
  "disarm", // 831
  "showOff", // 832
] as const;

export type KeywordId = (typeof KEYWORD_IDS)[number];

/**
 * What a [Show Off] asks for (832.1.c): "reveal [Object] from your hand and/or
 * pick [Object] from among friendly game objects", as the card is played.
 * `filter` says which objects (the engine adds the zones: the hand and the
 * board, always friendly); `count` how many; `distinctNames`, "with different
 * names". The objects chosen are bound as `showedOff` for the linked effect
 * (832.1.c.1).
 */
export interface ShowOffSpec {
  readonly filter: ObjectFilter;
  readonly count: number;
  readonly distinctNames?: true;
}

/** The binding of the objects a [Show Off] chose, for its linked effect (832.1.c.1). */
export const SHOW_OFF_BINDING = "showedOff";

/** "[Repeat] equal to its cost" / "[Flow] equal to its cost": the printed cost of the card itself (206). */
export interface PrintedCostValue {
  readonly printedCost: true;
}

export function isPrintedCostValue(value: unknown): value is PrintedCostValue {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.hasOwn(value, "printedCost") &&
    (value as { printedCost?: unknown }).printedCost === true
  );
}

/**
 * One keyword on a card or ability. `value` is its number ("[Assault 2]"),
 * its cost ("[Equip] [1]", "[Repeat] [2]", a Flow cost), the card's printed
 * cost ("[Repeat] equal to its cost") or, before sharing what the ability
 * had, a dynamic amount ("[Assault] equal to the number of enemy units
 * here"). `ability` is the dependent ability of a Dependent Keyword
 * (727.1: "[Legion][>] I cost [2] less"): inactive until the keyword's
 * condition is met.
 */
export interface KeywordInstance {
  readonly id: KeywordId;
  readonly value?: number | CostExpr | DynamicAmount | PrintedCostValue;
  readonly ability?: Ability;
  /** Other Base Costs for Empower (204.1.b). */
  readonly alternativeCosts?: readonly CostExpr[];
  /** What [Show Off] reveals or picks (832.1.c). */
  readonly showOff?: ShowOffSpec;
}
