/**
 * Keywords (805–832) and the keyword instances a card or ability carries.
 */

import type { Ability } from "./ability";
import type { CostExpr } from "./cost";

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
 * One keyword on a card or ability. `value` is its number ("[Assault 2]",
 * "[Level 6]") or its cost ("[Equip] [1]", "[Repeat] [2]", a Flow cost).
 * `ability` is the dependent ability of a Dependent Keyword (727.1: "[Legion][>]
 * I cost [2] less"): inactive until the keyword's condition is met.
 */
export interface KeywordInstance {
  readonly id: KeywordId;
  readonly value?: number | CostExpr;
  readonly ability?: Ability;
  /** Other Base Costs for Empower (204.1.b). */
  readonly alternativeCosts?: readonly CostExpr[];
}
