/**
 * Server-side page slices of the catalog: `/cards` and the deck editor fetch
 * one page at a time, so the full catalog with rules text never travels to the
 * client. Pure; the routes and the pages call these same functions.
 */

import { DOMAINS } from "@/lib/sim/engine";
import type { CatalogCard } from "./catalog-schema";
import { groupLibraryEntries, type LibraryEntry } from "./card-detail";
import { filterCatalog, type CatalogFilters } from "./catalog-filter";
import { candidatesFor, filterByDomain, type DeckSlotKind, type DomainFilter } from "./deck-editor";

export const CARD_PAGE_SIZE = 24;
export const DECK_PAGE_SIZE = 40;
const MAX_PAGE_SIZE = 60;

export interface CatalogPage {
  readonly total: number;
  readonly cards: CatalogCard[];
}

/** Clamps an untrusted `offset`/`limit` query pair to safe page bounds. */
export function parsePageWindow(
  params: { get(name: string): string | null },
  defaultLimit: number,
): { offset: number; limit: number } {
  const rawOffset = Number(params.get("offset") ?? 0);
  const rawLimit = Number(params.get("limit") ?? defaultLimit);
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.trunc(rawOffset)) : 0;
  const limit = Number.isFinite(rawLimit)
    ? Math.min(MAX_PAGE_SIZE, Math.max(1, Math.trunc(rawLimit)))
    : defaultLimit;
  return { offset, limit };
}

/** Uma página da biblioteca: variantes de token agrupadas num só item (#667). */
export interface LibraryPage {
  readonly total: number;
  readonly entries: LibraryEntry[];
}

/** Como `catalogPage`, mas por item da grade: `total` conta famílias de token uma vez. */
export function libraryPage(
  catalog: readonly CatalogCard[],
  filters: CatalogFilters,
  offset = 0,
  limit = CARD_PAGE_SIZE,
): LibraryPage {
  const entries = groupLibraryEntries(filterCatalog(catalog, filters));
  return { total: entries.length, entries: entries.slice(offset, offset + limit) };
}

export function catalogPage(
  catalog: readonly CatalogCard[],
  filters: CatalogFilters,
  offset = 0,
  limit = CARD_PAGE_SIZE,
): CatalogPage {
  const results = filterCatalog(catalog, filters);
  return { total: results.length, cards: results.slice(offset, offset + limit) };
}

export interface DeckCatalogQuery {
  readonly legend: string | null;
  readonly slot: DeckSlotKind;
  readonly q: string;
  readonly type: CatalogFilters["type"];
  readonly cost: number | null;
  readonly domain: DomainFilter | null;
  readonly offset: number;
  readonly limit: number;
}

export function deckCatalogPage(
  catalog: readonly CatalogCard[],
  query: DeckCatalogQuery,
): CatalogPage {
  const legend =
    query.legend === null
      ? undefined
      : catalog.find((card) => card.type === "legend" && card.name === query.legend);
  const mainLike = query.slot === "main" || query.slot === "sideboard";
  const candidates = candidatesFor(catalog, legend, query.slot);
  const results = filterByDomain(
    filterCatalog(candidates, {
      q: query.q.trim(),
      domains: [],
      type: mainLike ? query.type : null,
      costs: mainLike && query.cost !== null ? [query.cost] : [],
      keyword: null,
      set: null,
      playable: false,
    }),
    query.domain,
  );
  return {
    total: results.length,
    cards: results.slice(query.offset, query.offset + query.limit),
  };
}

/** Parses `/decks/catalog` and `/api/decks/catalog` query parameters. */
export function parseDeckCatalogQuery(params: {
  get(name: string): string | null;
}): DeckCatalogQuery {
  const slotParam = params.get("slot");
  const slot: DeckSlotKind =
    slotParam === "rune" || slotParam === "battlefield" || slotParam === "sideboard"
      ? slotParam
      : "main";
  const mainLike = slot === "main" || slot === "sideboard";
  const typeParam = params.get("type");
  const type =
    mainLike && (typeParam === "unit" || typeParam === "gear" || typeParam === "spell")
      ? typeParam
      : null;
  const rawCost = params.get("cost");
  const cost = mainLike && rawCost !== null && /^\d+$/.test(rawCost) ? Number(rawCost) : null;
  const rawDomain = params.get("domain");
  const domain: DomainFilter | null =
    rawDomain === "colorless" || (DOMAINS as readonly string[]).includes(rawDomain ?? "")
      ? (rawDomain as DomainFilter)
      : null;
  const { offset, limit } = parsePageWindow(params, DECK_PAGE_SIZE);
  return {
    legend: params.get("legend") || null,
    slot,
    q: (params.get("q") ?? "").trim(),
    type,
    cost,
    domain,
    offset,
    limit,
  };
}

/** Full catalog entries for the named cards (deck slot art); ignores unknown names. */
export function catalogCardsByNames(
  catalog: readonly CatalogCard[],
  names: readonly string[],
): CatalogCard[] {
  const byName = new Map(catalog.map((card) => [card.name, card]));
  return names.flatMap((name) => byName.get(name) ?? []);
}
