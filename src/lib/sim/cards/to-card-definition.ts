/**
 * Catalog entry → engine `CardDefinition`.
 *
 * The Power part of the cost (131) is one Domain per symbol. The Riftcodex
 * only gives how many symbols there are, so a single-domain card pays each
 * with its domain, and a card with several domains and Power reads its cost
 * from `data/overrides.json` (131.3.a, 135.2.e.6.c). Without an override the
 * card does not become a definition: guessing the cost would make it playable
 * with the wrong runes.
 */

import type { CardDefinition, CardTiming, Domain } from "@/lib/sim/engine";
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

/**
 * Timing from the printed [Action] / [Reaction] (806, 813); Reaction is the
 * wider one (813.2), and Quick-Draw has Reaction (819.1.b).
 */
export function timingOf(card: CatalogCard): CardTiming | undefined {
  const names = new Set(card.printedKeywords.map((keyword) => keyword.name));
  if (names.has("Reaction") || names.has("Quick-Draw")) return "reaction";
  if (names.has("Action")) return "action";
  return undefined;
}

function powerCostOf(card: CatalogCard, overrides: CardOverrides): readonly Domain[] {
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
    throw new CardCatalogError(
      `"${card.name}": the domain of its ${card.powerCount} Power symbol(s) is not in the data; add it to data/overrides.json (powerCost)`,
    );
  }
  if (override.length !== card.powerCount) {
    throw new CardCatalogError(
      `"${card.name}": the override has ${override.length} Power symbol(s), the card prints ${card.powerCount}`,
    );
  }
  const outside = override.filter((domain) => !card.domains.includes(domain));
  if (outside.length > 0) {
    throw new CardCatalogError(
      `"${card.name}": override domains ${outside.join(", ")} are not domains of the card`,
    );
  }
  return override;
}

export function toCardDefinition(
  card: CatalogCard,
  overrides: CardOverrides = CARD_OVERRIDES,
): CardDefinition {
  const timing = timingOf(card);
  return {
    id: cardIdOf(card.name),
    name: card.name,
    type: card.type,
    domains: card.domains,
    energyCost: card.energyCost ?? 0,
    powerCost: powerCostOf(card, overrides),
    ...(card.might !== null ? { might: card.might } : {}),
    ...(timing !== undefined ? { timing } : {}),
    tags: card.tags,
  };
}
