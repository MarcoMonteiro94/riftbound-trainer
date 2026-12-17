/**
 * Detalhe de carta (#667): slug da URL `/cards/<slug>`, agrupamento das
 * variantes de um token na grade da biblioteca e os fatos de impressão
 * (set, número, raridade, artista). Puro: sem rede, relógio ou DOM.
 */

import { setLabel } from "./set-names";
import type { CardPrint, CatalogCard } from "./catalog-schema";

/** `Akali - Deadly Weapon` → `akali-deadly-weapon`; `Bird // Bomb` → `bird-bomb`. */
export function cardSlug(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function findCardBySlug(
  catalog: readonly CatalogCard[],
  slug: string,
): CatalogCard | undefined {
  return catalog.find((card) => cardSlug(card.name) === slug);
}

/** Família de um token: `Bird // Bomb` e `Bird // Buff` pertencem à família `Bird`. Outras cartas: null. */
export function tokenFamily(card: Pick<CatalogCard, "name" | "supertype">): string | null {
  return card.supertype === "token" ? (card.name.split(" // ")[0] ?? card.name) : null;
}

/** Todas as cartas da mesma família de token (incluindo a própria), na ordem do catálogo. */
export function tokenVariants(catalog: readonly CatalogCard[], card: CatalogCard): CatalogCard[] {
  const family = tokenFamily(card);
  if (family === null) return [card];
  return catalog.filter((other) => tokenFamily(other) === family);
}

export interface LibraryEntry {
  readonly card: CatalogCard;
  /** Nomes das outras variantes do token que estão neste resultado (vazio para o resto). */
  readonly variants: readonly string[];
}

/**
 * A grade da biblioteca mostra uma carta por família de token: a primeira do
 * resultado representa as outras, que ficam em `variants`.
 */
export function groupLibraryEntries(cards: readonly CatalogCard[]): LibraryEntry[] {
  const entries: { card: CatalogCard; variants: string[] }[] = [];
  const byFamily = new Map<string, { card: CatalogCard; variants: string[] }>();
  for (const card of cards) {
    const family = tokenFamily(card);
    const existing = family === null ? undefined : byFamily.get(family);
    if (existing) {
      existing.variants.push(card.name);
      continue;
    }
    const entry = { card, variants: [] as string[] };
    entries.push(entry);
    if (family !== null) byFamily.set(family, entry);
  }
  return entries;
}

/**
 * O número de cartas que o site anuncia: o de entradas da biblioteca (tokens de uma família contam
 * uma vez), o mesmo que `/cards` lista sem filtro. Home, login e `/cards` usam este (#712).
 */
export function libraryCardCount(cards: readonly CatalogCard[]): number {
  return groupLibraryEntries(cards).length;
}

/** `ogn-202-298` → `202`; `unl-t02` → `T02`; `ogn-030a-298` → `030a`. */
export function printNumber(print: Pick<CardPrint, "riftbound_id">): string {
  const part = print.riftbound_id.split("-")[1] ?? "";
  return /^t\d/i.test(part) ? part.toUpperCase() : part;
}

export interface PrintFacts {
  readonly id: string;
  readonly set: string;
  readonly setLabel: string;
  readonly number: string;
  readonly rarity: string | null;
  readonly artist: string | null;
  /** "Alternate Art", "Overnumbered", "Signature"; vazio na impressão comum. */
  readonly finishes: readonly string[];
}

export function printFacts(print: CardPrint): PrintFacts {
  return {
    id: print.riftbound_id,
    set: print.set,
    setLabel: setLabel(print.set),
    number: printNumber(print),
    rarity: print.rarity ?? null,
    artist: print.artist ?? null,
    finishes: [
      ...(print.alternateArt ? ["Alternate Art"] : []),
      ...(print.overnumbered ? ["Overnumbered"] : []),
      ...(print.signature ? ["Signature"] : []),
    ],
  };
}
