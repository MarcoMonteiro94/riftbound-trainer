/**
 * Filters of the card browser (`/cards`): parsed from and written to the URL
 * query string, applied to the catalog. Pure: no React, no Next.
 *
 * Query: `q` (words, all must match name or rules text), `domain` (comma list,
 * a card matches any of them), `type`, `cost` (comma list of printed Energy
 * costs; 7 means 7 or more), `keyword`, `set`, `playable` (`1`: only cards the
 * trainer has full rules support for). Invalid values are ignored.
 */

import { CARD_TYPES, DOMAINS, type CardType, type Domain } from "@/lib/sim/engine";
import type { CatalogCard } from "./catalog-schema";
import { rulesLineToPlain } from "./rules-text";
import { cardRulesSupport } from "./rules-support";

export const MAX_COST_FILTER = 7;

export interface CatalogFilters {
  readonly q: string;
  readonly domains: readonly Domain[];
  readonly type: CardType | null;
  readonly costs: readonly number[];
  readonly keyword: string | null;
  readonly set: string | null;
  readonly playable: boolean;
}

export const EMPTY_FILTERS: CatalogFilters = {
  q: "",
  domains: [],
  type: null,
  costs: [],
  keyword: null,
  set: null,
  playable: false,
};

interface ParamsReader {
  get(name: string): string | null;
}

const list = (value: string | null): string[] =>
  value ? value.split(",").filter((part) => part !== "") : [];

export function parseCatalogFilters(params: ParamsReader): CatalogFilters {
  const type = params.get("type");
  const domains = DOMAINS.filter((d) => list(params.get("domain")).includes(d));
  const costs = [
    ...new Set(
      list(params.get("cost"))
        .filter((c) => /^\d+$/.test(c))
        .map(Number)
        .filter((c) => c <= MAX_COST_FILTER),
    ),
  ].sort((a, b) => a - b);
  return {
    q: (params.get("q") ?? "").trim(),
    domains,
    type: (CARD_TYPES as readonly string[]).includes(type ?? "") ? (type as CardType) : null,
    costs,
    keyword: params.get("keyword") || null,
    set: params.get("set") || null,
    playable: params.get("playable") === "1",
  };
}

export function catalogFiltersToParams(filters: CatalogFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.domains.length) params.set("domain", filters.domains.join(","));
  if (filters.type) params.set("type", filters.type);
  if (filters.costs.length) params.set("cost", filters.costs.join(","));
  if (filters.keyword) params.set("keyword", filters.keyword);
  if (filters.set) params.set("set", filters.set);
  if (filters.playable) params.set("playable", "1");
  return params;
}

export function hasActiveFilters(filters: CatalogFilters): boolean {
  return catalogFiltersToParams(filters).size > 0;
}

/** Active filters other than the search text (the search box is always visible): the "Filters (N)" badge. */
export function activeFilterCount(filters: CatalogFilters): number {
  return (
    filters.domains.length +
    filters.costs.length +
    (filters.type ? 1 : 0) +
    (filters.keyword ? 1 : 0) +
    (filters.set ? 1 : 0) +
    (filters.playable ? 1 : 0)
  );
}

const haystacks = new WeakMap<CatalogCard, string>();
function haystack(card: CatalogCard): string {
  let text = haystacks.get(card);
  if (text === undefined) {
    text = [card.name, ...card.rulesText.map(rulesLineToPlain)].join(" ").toLowerCase();
    haystacks.set(card, text);
  }
  return text;
}

export function filterCatalog(
  cards: readonly CatalogCard[],
  filters: CatalogFilters,
): CatalogCard[] {
  const words = filters.q.toLowerCase().split(/\s+/).filter(Boolean);
  return cards.filter((card) => {
    if (filters.type && card.type !== filters.type) return false;
    if (filters.domains.length && !card.domains.some((d) => filters.domains.includes(d))) {
      return false;
    }
    if (filters.costs.length) {
      const cost = card.energyCost;
      if (cost === null) return false;
      const bucket = Math.min(cost, MAX_COST_FILTER);
      if (!filters.costs.includes(bucket)) return false;
    }
    if (filters.keyword && !card.printedKeywords.some((k) => k.name === filters.keyword)) {
      return false;
    }
    if (filters.set && !card.prints.some((p) => p.set === filters.set)) return false;
    if (filters.playable && !cardRulesSupport(card)) return false;
    if (words.length) {
      const text = haystack(card);
      if (!words.every((w) => text.includes(w))) return false;
    }
    return true;
  });
}

export interface CatalogFacets {
  readonly keywords: string[];
  readonly sets: string[];
}

/** The keywords and sets that exist in the catalog, for the filter menus. */
export function catalogFacets(cards: readonly CatalogCard[]): CatalogFacets {
  const keywords = new Set<string>();
  const sets = new Set<string>();
  for (const card of cards) {
    for (const k of card.printedKeywords) keywords.add(k.name);
    for (const p of card.prints) sets.add(p.set);
  }
  return { keywords: [...keywords].sort(), sets: [...sets].sort() };
}
