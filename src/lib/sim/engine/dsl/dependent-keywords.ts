import { KEYWORDS } from "../keywords";
import { isDynamicAmount } from "./amount";
import type {
  ActivatedAbility,
  PassiveAbility,
  ReplacementAbility,
  TriggeredAbility,
} from "./ability";
import type { CostExpr } from "./cost";
import type { Condition } from "./condition";
import type { KeywordInstance } from "./keyword";

const empowered: Condition = { kind: "sourceEmpowered" };
const empoweredLimit = (limit: number): Condition =>
  limit <= 1 ? empowered : { kind: "empowerTimes", compare: { op: "gte", value: limit } };

function dependentCondition(keyword: KeywordInstance): Condition | undefined {
  switch (keyword.id) {
    case "legion":
      return { kind: "youPlayedAnotherCardThisTurn" };
    case "level":
      if (typeof keyword.value === "number") {
        return { kind: "xp", whose: "you", compare: { op: "gte", value: keyword.value } };
      }
      return undefined;
    case "empowered":
      return empowered;
    default:
      return undefined;
  }
}

function both(condition: Condition, existing?: Condition): Condition {
  return existing ? { kind: "all", conditions: [condition, existing] } : condition;
}

/**
 * Expand a keyword into its ability, preserving the dependent text's zone and
 * limit. `empowerLimit` is how many times the card can be Empowered (default 1).
 */
export function dependentKeywordAbilities(
  keywords: readonly KeywordInstance[],
  empowerLimit = 1,
): (PassiveAbility | TriggeredAbility | ActivatedAbility | ReplacementAbility)[] {
  const abilities: (
    | PassiveAbility
    | TriggeredAbility
    | ActivatedAbility
    | ReplacementAbility
  )[] = [];
  const occurrences = new Map<KeywordInstance["id"], number>();
  for (const keyword of keywords) {
    if (KEYWORDS[keyword.id].class !== "dependent" && keyword.id !== "empower") continue;
    const index = occurrences.get(keyword.id) ?? 0;
    occurrences.set(keyword.id, index + 1);
    const id = `kw:${keyword.id}:${index}`;
    if (
      keyword.id === "empower" &&
      typeof keyword.value === "object" &&
      !isDynamicAmount(keyword.value)
    ) {
      abilities.push({
        id,
        kind: "activated",
        cost: keyword.value as CostExpr,
        ...(keyword.alternativeCosts ? { alternativeCosts: keyword.alternativeCosts } : {}),
        condition: { kind: "not", condition: empoweredLimit(empowerLimit) },
        effect: { kind: "empower", target: "self" },
      });
    }
    const ability = keyword.ability;
    const condition = dependentCondition(keyword);
    if (!condition || !ability) continue;
    switch (ability.kind) {
      case "passive":
      case "activated":
        abilities.push({ ...ability, id, condition: both(condition, ability.condition) });
        break;
      case "triggered":
        abilities.push({
          ...ability,
          id,
          trigger: { ...ability.trigger, condition: both(condition, ability.trigger.condition) },
        });
        break;
      case "replacement":
        abilities.push({ ...ability, id, condition: both(condition, ability.condition) });
        break;
    }
  }
  return abilities;
}
