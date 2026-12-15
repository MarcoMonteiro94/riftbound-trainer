/**
 * Cobertura de regras do motor (#271): fonte única para biblioteca, editor,
 * import e prática. Uma carta é "trainer-ready" quando tem script registrado em
 * `CARD_SCRIPTS` ou não tem texto de regras (unidade vanilla, como Vanguard
 * Sergeant: joga igual com ou sem script).
 */

import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { getCardCatalog } from "./catalog";
import type { CatalogCard, CatalogSummary } from "./catalog-schema";
import type { DeckList } from "./deck-list";

/** Anything with a name; full catalog cards carry rulesText, compact summaries carry `supported`. */
type SupportCard = Pick<CatalogCard, "name"> & {
  readonly rulesText?: readonly string[];
  readonly supported?: boolean;
};

/** Se a carta tem um script de regras registrado pelo trainer. */
export function hasRulesScript(name: string): boolean {
  return Object.hasOwn(CARD_SCRIPTS, name);
}

/** Se o trainer joga a carta com todas as regras impressas. */
export function cardRulesSupport(card: SupportCard): boolean {
  if (card.supported !== undefined) return card.supported;
  if (card.rulesText !== undefined) return hasRulesScript(card.name) || card.rulesText.length === 0;
  return hasRulesScript(card.name);
}

export interface UnsupportedCard {
  readonly name: string;
  /** Copies of the card in the counted slots. */
  readonly count: number;
}

export type SupportScope = "main" | "all";

/**
 * Cartas do deck sem suporte completo, com as cópias somadas. `main` conta o
 * Main Deck (Chosen Champion incluído, 40 cartas); `all` inclui Legend, runas e
 * Battlefields, o setup inteiro da partida.
 */
export function unsupportedCards(
  list: DeckList,
  catalog: readonly (CatalogCard | CatalogSummary)[] = getCardCatalog(),
  scope: SupportScope = "all",
): UnsupportedCard[] {
  const byName = new Map(catalog.map((card) => [card.name, card]));
  const counts = new Map<string, number>();
  const add = (name: string, count: number) => {
    const card = byName.get(name);
    if (card === undefined || cardRulesSupport(card)) return;
    counts.set(name, (counts.get(name) ?? 0) + count);
  };
  if (scope === "all" && list.legend !== "") add(list.legend, 1);
  for (const { name, count } of list.mainDeck) add(name, count);
  if (list.champion !== "") add(list.champion, 1);
  if (scope === "all") {
    for (const { name, count } of list.runes) add(name, count);
    for (const name of list.battlefields) add(name, 1);
  }
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

export function unsupportedCardCount(
  list: DeckList,
  catalog: readonly (CatalogCard | CatalogSummary)[] = getCardCatalog(),
  scope: SupportScope = "all",
): number {
  return unsupportedCards(list, catalog, scope).reduce((total, card) => total + card.count, 0);
}
