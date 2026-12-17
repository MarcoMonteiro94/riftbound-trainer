/**
 * Partida de decks aleatórios legais (#599): para uma dupla de legends e uma
 * seed, monta dois decks que passam em `validateDeck`, só com cartas que têm
 * script (`hasRulesScript`), e devolve a config e as definições prontas para
 * `playMatch`. O sorteio é determinista (mulberry32); fica fora do engine.
 */

import { getCardCatalog } from "@/lib/sim/cards/catalog";
import type { CatalogCard } from "@/lib/sim/cards/catalog-schema";
import { deckListToConfig } from "@/lib/sim/cards/deck-list-to-config";
import { legendChampionTags, validateDeck, type DeckList } from "@/lib/sim/cards/deck-list";
import { hasRulesScript } from "@/lib/sim/cards/rules-support";
import type { CardDefinitionMap, GameConfigInput } from "@/lib/sim/engine";

function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}

/** A legal deck of `legendName` with scripted cards only, mostly units. */
export function randomDeckList(legendName: string, random: () => number): DeckList {
  const catalog = getCardCatalog();
  const legend = catalog.find((card) => card.name === legendName && card.type === "legend");
  if (legend === undefined) throw new Error(`not a legend: ${legendName}`);
  const identity = new Set(legend.domains);
  const fits = (card: CatalogCard) => card.domains.every((domain) => identity.has(domain));
  const tags = legendChampionTags(legend);
  const scripted = catalog.filter((card) => hasRulesScript(card.name) && fits(card));

  const champions = scripted.filter(
    (card) =>
      card.type === "unit" &&
      card.supertype === "champion" &&
      card.tags.some((tag) => tags.includes(tag)),
  );
  const champion = shuffled(champions, random)[0];
  if (champion === undefined) throw new Error(`no scripted champion for ${legendName}`);

  const pool = shuffled(
    scripted.filter(
      (card) =>
        ["unit", "gear", "spell"].includes(card.type) &&
        card.supertype !== "token" &&
        card.supertype !== "signature" &&
        card.name !== champion.name,
    ),
    random,
  );
  // Units first: the point is a crowded board.
  const ordered = [
    ...pool.filter((card) => card.type === "unit"),
    ...pool.filter((card) => card.type !== "unit"),
  ];
  const counts = new Map<string, number>();
  let size = 1; // the Chosen Champion
  for (const card of ordered) {
    if (size >= 40) break;
    const copies = Math.min(3, 40 - size);
    counts.set(card.name, copies);
    size += copies;
  }
  const runes = catalog.filter((card) => card.type === "rune" && fits(card));
  const runeDomains = legend.domains.length;
  const perRune = 12 / runeDomains;
  const battlefields = shuffled(
    scripted.filter((card) => card.type === "battlefield"),
    random,
  ).slice(0, 3);

  const list: DeckList = {
    legend: legend.name,
    champion: champion.name,
    mainDeck: [...counts].map(([name, count]) => ({ name, count })),
    runes: legend.domains.map((domain) => ({
      name: runes.find((rune) => rune.domains.includes(domain))!.name,
      count: perRune,
    })),
    battlefields: battlefields.map((card) => card.name),
  };
  const issues = validateDeck(list, catalog);
  if (issues.length > 0) {
    throw new Error(`illegal random deck: ${issues.map((issue) => issue.message).join(" ")}`);
  }
  return list;
}

export interface RandomMatch {
  readonly config: GameConfigInput;
  readonly defs: CardDefinitionMap;
}

export function randomMatch(legends: readonly [string, string], seed: number): RandomMatch {
  const random = mulberry32(seed);
  const catalog = getCardCatalog();
  const first = deckListToConfig(randomDeckList(legends[0], random), catalog);
  const second = deckListToConfig(randomDeckList(legends[1], random), catalog);
  return {
    config: { seed, mode: "duel", players: { p1: first.config, p2: second.config } },
    defs: { ...first.defs, ...second.defs },
  };
}
