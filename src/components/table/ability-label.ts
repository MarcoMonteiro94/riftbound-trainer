import {
  activatedAbilitiesOf,
  baseCostOptions,
  type CardDefinitionMap,
  type CardInstanceId,
  type CostExpr,
  type EngineRules,
  type GameState,
} from "@/lib/sim/engine";
import { findCatalogCard } from "@/lib/sim/cards/catalog";
import { printedAbilityText } from "@/lib/sim/client";

/** "addEnergyForShowdowns" → "Add energy for showdowns". */
function humanize(id: string): string {
  const words = id.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The short name of an ability: derived keyword abilities read as the keyword ("Empower"). */
export function abilityName(abilityId: string): string {
  const keyword = /^kw:([A-Za-z]+):\d+$/.exec(abilityId);
  return keyword ? humanize(keyword[1]!) : humanize(abilityId);
}

const SYMBOL_NAME: Record<string, string> = { A: "Rainbow", C: "Rainbow" };

/** What the ability costs, as the player reads it: "2 Energy, Fury, Exhaust". */
export function costText(cost: CostExpr): string {
  const parts: string[] = [];
  if (cost.energy) parts.push(`${cost.energy} Energy`);
  for (const symbol of cost.power ?? []) {
    parts.push(SYMBOL_NAME[symbol] ?? humanize(String(symbol)));
  }
  if (cost.spendXp) parts.push(`${cost.spendXp} XP`);
  if (cost.exhaustSelf) parts.push("Exhaust");
  if (cost.disempowerSelf) parts.push("Disempower");
  if (cost.killSelf) parts.push("Kill this");
  if (cost.banishSelf) parts.push("Banish this");
  if (cost.recycleSelf) parts.push("Recycle this");
  return parts.join(", ");
}

/** One piece of a cost, for the icons on the action button. */
export type CostPart =
  | { readonly kind: "energy"; readonly amount: number }
  | { readonly kind: "power"; readonly symbol: string; readonly name: string }
  | { readonly kind: "exhaust" }
  | { readonly kind: "text"; readonly text: string };

/** The cost as icons: energy badge, power symbols, the exhaust glyph; the rest stays text. */
export function costParts(cost: CostExpr): CostPart[] {
  const parts: CostPart[] = [];
  if (cost.energy) parts.push({ kind: "energy", amount: cost.energy });
  for (const symbol of cost.power ?? []) {
    parts.push({
      kind: "power",
      symbol: String(symbol),
      name: SYMBOL_NAME[symbol] ?? humanize(String(symbol)),
    });
  }
  if (cost.spendXp) parts.push({ kind: "text", text: `${cost.spendXp} XP` });
  if (cost.exhaustSelf) parts.push({ kind: "exhaust" });
  if (cost.disempowerSelf) parts.push({ kind: "text", text: "Disempower" });
  if (cost.killSelf) parts.push({ kind: "text", text: "Kill this" });
  if (cost.banishSelf) parts.push({ kind: "text", text: "Banish this" });
  if (cost.recycleSelf) parts.push({ kind: "text", text: "Recycle this" });
  return parts;
}

function printedText(
  state: GameState,
  defs: CardDefinitionMap,
  sourceId: CardInstanceId,
  abilityId: string,
): string | null {
  const card = state.cards[sourceId];
  const name = card === undefined ? undefined : defs[card.defId]?.name;
  const printed = name === undefined ? undefined : findCatalogCard(name);
  return printed === undefined ? null : printedAbilityText(abilityId, printed.rulesText);
}

export interface AbilityDescription {
  /** "Activate: Empower (2 Energy, Fury)": the full name, for the accessible label. */
  readonly label: string;
  /** The button's word: "Empower" for a keyword ability, "Activate" for the rest. */
  readonly short: string;
  readonly parts: readonly CostPart[];
}

/** How one legal option of an ability reads: the full label, the short word and the cost icons. */
export function describeAbility(
  state: GameState,
  defs: CardDefinitionMap,
  sourceId: CardInstanceId,
  abilityId: string,
  costChoice: number,
  providers: EngineRules["effectProviders"] = [],
): AbilityDescription {
  const ability = activatedAbilitiesOf(state, defs, sourceId, providers).find(
    (a) => a.id === abilityId,
  );
  // #762: the printed effect of the line, not the script's id ("Play sand soldier after equipment").
  const printed = printedText(state, defs, sourceId, abilityId);
  const name = printed ?? abilityName(abilityId);
  const cost = ability ? (baseCostOptions(ability)[costChoice] ?? ability.cost) : undefined;
  const text = cost ? costText(cost) : "";
  return {
    label: text ? `Activate: ${name} (${text})` : `Activate: ${name}`,
    short: /^kw:/.test(abilityId) ? name : "Activate",
    parts: cost ? costParts(cost) : [],
  };
}

/** "Activate: Empower (2 Energy, Fury)": the label of one legal option of an ability. */
export function abilityLabel(
  state: GameState,
  defs: CardDefinitionMap,
  sourceId: CardInstanceId,
  abilityId: string,
  costChoice: number,
  providers: EngineRules["effectProviders"] = [],
): string {
  return describeAbility(state, defs, sourceId, abilityId, costChoice, providers).label;
}
