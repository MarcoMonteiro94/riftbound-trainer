/**
 * Compact catalog index for client components: only the fields deck rules and
 * menus need (no rules text, art, printings or keyword details). Encoded as
 * tuples because the property names of the catalog objects would double the payload.
 */

import type { CardType, Domain } from "@/lib/sim/engine";
import type { CatalogCard, CatalogSummary, Supertype } from "./catalog-schema";
import { cardRulesSupport } from "./rules-support";

export type CatalogIndexEntry = readonly [
  name: string,
  type: CardType,
  supertype: Supertype | null,
  domains: readonly Domain[],
  energyCost: number | null,
  tags: readonly string[],
  supported: boolean,
];

export type CatalogIndex = readonly CatalogIndexEntry[];

export function toCatalogIndex(cards: readonly CatalogCard[]): CatalogIndex {
  return cards.map((card) => [
    card.name,
    card.type,
    card.supertype,
    [...card.domains],
    card.energyCost,
    [...card.tags],
    cardRulesSupport(card),
  ]);
}

export function fromCatalogIndex(index: CatalogIndex): CatalogSummary[] {
  return index.map(([name, type, supertype, domains, energyCost, tags, supported]) => ({
    name,
    type,
    supertype,
    domains,
    energyCost,
    tags,
    supported,
  }));
}
