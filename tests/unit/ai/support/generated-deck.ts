/**
 * Gerador de decks legais a partir do catálogo real, sem Math.random (LCG
 * com seed). Usado pelos testes de invariantes bot × bot (#598, #654).
 */
import {
  cardRulesSupport,
  getCardCatalog,
  hasRulesScript,
  legendChampionTags,
  validateDeck,
  type DeckList,
} from "@/lib/sim/cards";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";

export const catalog = getCardCatalog();

export function lcg(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const isModal = (name: string) =>
  JSON.stringify(CARD_SCRIPTS[name]?.effect ?? null).includes('"chooseMode"');

export const supportedLegends = catalog
  .filter((card) => card.type === "legend" && cardRulesSupport(card))
  .map((card) => card.name);

export function randomDeck(legendName: string, seed: number): DeckList | undefined {
  const next = lcg(seed);
  const legend = catalog.find((card) => card.name === legendName)!;
  const identity = new Set(legend.domains);
  const fits = (card: (typeof catalog)[number]) =>
    card.domains.every((domain) => identity.has(domain));
  const tags = legendChampionTags(legend).map((tag) => tag.toLowerCase());
  const supported = catalog.filter((card) => cardRulesSupport(card) && fits(card));
  const champions = supported.filter(
    (card) =>
      card.type === "unit" &&
      card.supertype === "champion" &&
      card.tags.some((tag) => tags.includes(tag.toLowerCase())),
  );
  if (champions.length === 0) return undefined;
  const champion = champions[Math.floor(next() * champions.length)]!;
  const pool = supported.filter(
    (card) =>
      (card.type === "unit" || card.type === "gear" || card.type === "spell") &&
      card.supertype !== "token" &&
      card.supertype !== "signature" &&
      card.supertype !== "champion" &&
      hasRulesScript(card.name),
  );
  const weighted = pool.flatMap((card) => (isModal(card.name) ? [card, card, card, card] : [card]));
  const counts = new Map<string, number>();
  let total = 1;
  for (let guard = 0; total < 40 && guard < 5_000 && weighted.length > 0; guard++) {
    const card = weighted[Math.floor(next() * weighted.length)]!;
    const have = counts.get(card.name) ?? 0;
    if (have >= 3) continue;
    counts.set(card.name, have + 1);
    total++;
  }
  const runes = supported.filter((card) => card.type === "rune");
  const battlefields = catalog.filter(
    (card) => card.type === "battlefield" && cardRulesSupport(card),
  );
  if (runes.length === 0 || battlefields.length < 3) return undefined;
  const pickRunes = Array.from({ length: 12 }, (_, i) => runes[i % runes.length]!.name);
  const runeEntries = [...new Set(pickRunes)].map((name) => ({
    name,
    count: pickRunes.filter((rune) => rune === name).length,
  }));
  const start = Math.floor(next() * (battlefields.length - 2));
  const list: DeckList = {
    legend: legendName,
    champion: champion.name,
    mainDeck: [...counts].map(([name, count]) => ({ name, count })),
    runes: runeEntries,
    battlefields: battlefields.slice(start, start + 3).map((card) => card.name),
  };
  return validateDeck(list, catalog).length === 0 ? list : undefined;
}
