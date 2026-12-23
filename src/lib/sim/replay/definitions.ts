/**
 * Definições e listas de um replay, derivadas do catálogo atual: a
 * configuração guarda os ids, então o replay não depende do deck salvo (que
 * pode ter mudado ou sido apagado).
 */

import { getCardCatalog } from "@/lib/sim/cards/catalog";
import type { CatalogCard } from "@/lib/sim/cards/catalog-schema";
import type { DeckList, DeckListEntry } from "@/lib/sim/cards/deck-list";
import { hasRulesScript } from "@/lib/sim/cards/rules-support";
import { cardIdOf, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import { TOKEN_DEFINITIONS } from "@/lib/sim/cards/tokens";
import type { CardDefinition, CardDefinitionMap, DeckConfig, Seat } from "@/lib/sim/engine";
import type { GameConfigInput } from "@/lib/sim/engine/config";

function configIds(deck: DeckConfig): string[] {
  return [
    deck.legend,
    deck.champion,
    ...deck.mainDeck,
    ...deck.runeDeck,
    ...deck.battlefields,
    ...(deck.sideLegends ?? []),
    ...(deck.collection ?? []),
  ];
}

/**
 * As definições das cartas citadas na configuração. Uma carta que o catálogo
 * não tem mais fica de fora, e o replay responde "versão antiga".
 */
export function replayDefinitions(
  config: GameConfigInput,
  catalog: readonly CatalogCard[] = getCardCatalog(),
): CardDefinitionMap {
  const byId = new Map(catalog.map((card) => [cardIdOf(card.name), card]));
  const defs: Record<string, CardDefinition> = { ...TOKEN_DEFINITIONS };
  for (const id of new Set(
    [config.players.p1, config.players.p2].flatMap((deck) => configIds(deck)),
  )) {
    const card = byId.get(id);
    if (card === undefined) continue;
    const def = toCardDefinition(card);
    defs[def.id] = hasRulesScript(card.name) ? def : { ...def, keywords: undefined };
  }
  return defs;
}

/** As listas por nome canônico a partir da configuração (partidas de treino). */
export function deckListsFromConfig(
  config: GameConfigInput,
  defs: CardDefinitionMap,
): Record<Seat, DeckList> {
  const name = (id: string) => defs[id]?.name ?? id;
  const entries = (ids: readonly string[]): DeckListEntry[] => {
    const counts = new Map<string, number>();
    for (const id of ids) counts.set(name(id), (counts.get(name(id)) ?? 0) + 1);
    return [...counts].map(([card, count]) => ({ name: card, count }));
  };
  const list = (deck: DeckConfig): DeckList => ({
    legend: name(deck.legend),
    champion: name(deck.champion),
    mainDeck: entries(deck.mainDeck),
    runes: entries(deck.runeDeck),
    battlefields: deck.battlefields.map(name),
  });
  return { p1: list(config.players.p1), p2: list(config.players.p2) };
}
