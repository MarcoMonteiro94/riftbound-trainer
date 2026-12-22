/**
 * Catalog entry → engine `CardDefinition`.
 *
 * The Power part of the cost (131.3) is one `PowerSymbol` per symbol. The
 * Riftcodex only gives how many symbols there are, so a single-domain card
 * pays each with its domain, and a card with several domains prints [C], the
 * split symbol any of its domains pays (135.2.e.6.c): every multi-domain card
 * with Power in the catalog was checked against its image. `data/overrides.json`
 * can still give a card other symbols.
 */

import {
  cachePassiveMeta,
  cacheTriggerMeta,
  findUnmodelledUses,
  type CardDefinition,
  type KeywordInstance,
  type PowerSymbol,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import type { ScriptMap } from "@/lib/sim/scripts";
import { cardOverridesSchema, type CardOverrides, type CatalogCard } from "./catalog-schema";
import overridesJson from "./data/overrides.json";

export const CARD_OVERRIDES: CardOverrides = cardOverridesSchema.parse(overridesJson);

export class CardCatalogError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CardCatalogError";
  }
}

/** Stable definition id from the canonical name: "Jinx - Rebel" → "jinx-rebel". */
export function cardIdOf(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** The printed keywords that give a card its timing (806, 813, 819.1.b), by catalog name. */
const TIMING_KEYWORDS: Readonly<Record<string, KeywordInstance>> = {
  Action: { id: "action" },
  Reaction: { id: "reaction" },
  "Quick-Draw": { id: "quickDraw" },
};

/**
 * The card's printed timing keywords ([Action], [Reaction], [Quick-Draw]);
 * the engine reads its timing from them (`timingOf`, 813.2, 819.1.b).
 */
export function timingKeywordsOf(card: CatalogCard): KeywordInstance[] {
  const names = new Set(card.printedKeywords.map((keyword) => keyword.name));
  return Object.entries(TIMING_KEYWORDS)
    .filter(([name]) => names.has(name))
    .map(([, keyword]) => keyword);
}

function powerCostOf(card: CatalogCard, overrides: CardOverrides): readonly PowerSymbol[] {
  if (card.powerCount === 0) return [];
  if (card.powerCostVerified) {
    const [domain] = card.domains;
    if (card.domains.length !== 1 || domain === undefined) {
      throw new CardCatalogError(
        `"${card.name}": powerCostVerified needs exactly one domain, has ${card.domains.length}`,
      );
    }
    return Array.from({ length: card.powerCount }, () => domain);
  }
  const override = overrides.powerCost[card.name];
  if (override === undefined) {
    if (card.domains.length < 2) {
      throw new CardCatalogError(
        `"${card.name}": ${card.powerCount} Power symbol(s) on a card with ${card.domains.length} domains; add its cost to data/overrides.json (powerCost)`,
      );
    }
    return Array.from({ length: card.powerCount }, (): PowerSymbol => "C");
  }
  if (override.length !== card.powerCount) {
    throw new CardCatalogError(
      `"${card.name}": the override has ${override.length} Power symbol(s), the card prints ${card.powerCount}`,
    );
  }
  const outside = override.filter(
    (symbol) => symbol !== "C" && symbol !== "A" && !card.domains.includes(symbol),
  );
  if (outside.length > 0) {
    throw new CardCatalogError(
      `"${card.name}": override domains ${outside.join(", ")} are not domains of the card`,
    );
  }
  return override;
}

/**
 * The engine definition of `card`: its printed data, plus its script's
 * abilities and spell effect when `scripts` has one for its name (the Basic
 * Runes' Add abilities, 164.2).
 */
export function toCardDefinition(
  card: CatalogCard,
  overrides: CardOverrides = CARD_OVERRIDES,
  scripts: ScriptMap = CARD_SCRIPTS,
): CardDefinition {
  const script = Object.hasOwn(scripts, card.name) ? scripts[card.name] : undefined;
  const keywords = [...timingKeywordsOf(card), ...(script?.keywords ?? [])];
  const mightBonus =
    script?.mightBonus ??
    (Object.hasOwn(overrides.mightBonus ?? {}, card.name)
      ? overrides.mightBonus?.[card.name]
      : undefined);
  const definition: CardDefinition = {
    id: cardIdOf(card.name),
    name: card.name,
    type: card.type,
    ...(card.unitGear === true ? { unitGear: true as const } : {}),
    ...(card.supertype !== null ? { supertype: card.supertype } : {}),
    domains: card.domains,
    energyCost: card.energyCost ?? 0,
    powerCost: powerCostOf(card, overrides),
    ...(card.might !== null ? { might: card.might } : {}),
    ...(keywords.length > 0 ? { keywords } : {}),
    tags: card.tags,
    ...(script && script.abilities.length > 0 ? { abilities: script.abilities } : {}),
    ...(script?.effectText !== undefined ? { effectText: script.effectText } : {}),
    ...(mightBonus !== undefined ? { mightBonus } : {}),
    ...(script?.effect !== undefined ? { effect: script.effect } : {}),
    ...(script?.asPlayed !== undefined ? { asPlayed: script.asPlayed } : {}),
    ...(script?.additionalCosts !== undefined ? { additionalCosts: script.additionalCosts } : {}),
    ...(script?.anyNumberOfBuffs ? { anyNumberOfBuffs: true as const } : {}),
    ...(script?.empowerLimit !== undefined ? { empowerLimit: script.empowerLimit } : {}),
  };
  const [unmodelled] = findUnmodelledUses(definition);
  if (unmodelled !== undefined) {
    throw new CardCatalogError(`"${card.name}": ${unmodelled.message}`);
  }
  return cacheTriggerMeta(cachePassiveMeta(definition));
}
