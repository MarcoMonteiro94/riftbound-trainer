/**
 * Decks legais gerados a partir do catálogo (#602): para uma seed, sorteia um
 * Champion scriptado da Legend e monta um deck que passa em `validateDeck`,
 * só com cartas que têm script (`hasRulesScript`) e, de preferência, muitas
 * unidades. É a base da arena e do teste de fumaça com decks reais; o sorteio
 * é determinista (mulberry32) e fica fora do engine.
 */

import type { CardDefinitionMap, DeckConfig, GameConfigInput } from "@/lib/sim/engine";
import type { CatalogCard } from "../catalog-schema";
import { getCardCatalog } from "../catalog";
import { deckListToConfig } from "../deck-list-to-config";
import { legendChampionTags, validateDeck, type DeckList } from "../deck-list";
import { hasRulesScript } from "../rules-support";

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

/** Every Legend name of the catalog, in catalog order. */
export function catalogLegendNames(catalog: readonly CatalogCard[] = getCardCatalog()): string[] {
  return catalog.filter((card) => card.type === "legend").map((card) => card.name);
}

/** Legends that can build a scripted legal deck (they have a scripted champion). */
export function deckableLegendNames(catalog: readonly CatalogCard[] = getCardCatalog()): string[] {
  return catalogLegendNames(catalog).filter((name) => {
    const legend = catalog.find((card) => card.name === name && card.type === "legend");
    if (legend === undefined) return false;
    const identity = new Set(legend.domains);
    const tags = legendChampionTags(legend);
    return catalog.some(
      (card) =>
        card.type === "unit" &&
        card.supertype === "champion" &&
        hasRulesScript(card.name) &&
        card.domains.every((domain) => identity.has(domain)) &&
        card.tags.some((tag) => tags.includes(tag)),
    );
  });
}

export type DeckMix = "crowded" | "balanced" | "crowded-spells";

/** A legal deck of `legendName` with scripted cards only. */
export function randomDeckList(
  legendName: string,
  random: () => number,
  catalog: readonly CatalogCard[] = getCardCatalog(),
  mix: DeckMix = "crowded",
): DeckList {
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
  const counts = new Map<string, number>();
  let size = 1; // the Chosen Champion
  const addCopies = (card: CatalogCard, limit: number) => {
    if (size >= 40 || limit <= 0) return;
    const already = counts.get(card.name) ?? 0;
    const copies = Math.min(3 - already, 40 - size, limit);
    if (copies <= 0) return;
    counts.set(card.name, already + copies);
    size += copies;
  };
  const byType = (type: string) => pool.filter((card) => card.type === type);
  const addTargets = (targets: readonly (readonly [string, number])[]) => {
    for (const [type, target] of targets) {
      let remaining = target;
      for (const card of byType(type)) {
        if (remaining <= 0 || size >= 40) break;
        const before = size;
        addCopies(card, remaining);
        remaining -= size - before;
      }
    }
    for (const card of pool) {
      if (size >= 40) break;
      addCopies(card, 40 - size);
    }
  };
  if (mix === "crowded") {
    // Units first: the point is a crowded board (#599).
    const ordered = [
      ...pool.filter((card) => card.type === "unit"),
      ...pool.filter((card) => card.type !== "unit"),
    ];
    for (const card of ordered) {
      if (size >= 40) break;
      addCopies(card, 40 - size);
    }
  } else if (mix === "balanced") {
    // "balanced": a realistic mix of units, spells and gear (#602).
    addTargets([
      ["unit", 22],
      ["spell", 8],
      ["gear", 9],
    ]);
  } else {
    // "crowded-spells" (#1372): mostly units (a crowded board) plus spells,
    // so property and match tests exercise spells.
    addTargets([
      ["unit", 30],
      ["spell", 6],
      ["gear", 3],
    ]);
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

export interface CatalogDeck {
  readonly legend: string;
  readonly list: DeckList;
  readonly config: DeckConfig;
  readonly defs: CardDefinitionMap;
}

/** A seeded legal deck of `legendName` with its engine config and definitions. */
export function catalogDeck(
  legendName: string,
  seed: number,
  catalog: readonly CatalogCard[] = getCardCatalog(),
): CatalogDeck {
  const list = randomDeckList(legendName, mulberry32(seed), catalog, "balanced");
  const converted = deckListToConfig(list, catalog);
  return { legend: legendName, list, config: converted.config, defs: converted.defs };
}

/**
 * `count` distinct Legend decks generated from `seed` (default: all 60 Legends,
 * in a seeded order). Each deck has its own seeded card selection.
 */
export function catalogDeckPool(
  seed: number,
  count: number = deckableLegendNames().length,
  catalog: readonly CatalogCard[] = getCardCatalog(),
): CatalogDeck[] {
  const legends = shuffled(deckableLegendNames(catalog), mulberry32(seed)).slice(0, count);
  const random = mulberry32((seed ^ 0x9e3779b9) | 0);
  return legends.map((legend) => {
    const list = randomDeckList(legend, random, catalog, "balanced");
    const converted = deckListToConfig(list, catalog);
    return { legend, list, config: converted.config, defs: converted.defs };
  });
}

export interface RandomMatch {
  readonly config: GameConfigInput;
  readonly defs: CardDefinitionMap;
}

/** A seeded match between the given Legends, each with a legal scripted deck. */
export function randomMatch(
  legends: readonly [string, string],
  seed: number,
  catalog: readonly CatalogCard[] = getCardCatalog(),
  mix: DeckMix = "crowded-spells",
): RandomMatch {
  const random = mulberry32(seed);
  const first = deckListToConfig(randomDeckList(legends[0], random, catalog, mix), catalog);
  const second = deckListToConfig(randomDeckList(legends[1], random, catalog, mix), catalog);
  return {
    config: { seed, mode: "duel", players: { p1: first.config, p2: second.config } },
    defs: { ...first.defs, ...second.defs },
  };
}

/** A match between two pool decks, merging both definition maps (and tokens). */
export function catalogMatch(seed: number, first: CatalogDeck, second: CatalogDeck): RandomMatch {
  return {
    config: { seed, mode: "duel", players: { p1: first.config, p2: second.config } },
    defs: { ...first.defs, ...second.defs },
  };
}
