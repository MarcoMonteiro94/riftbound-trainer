/**
 * #598: com `pendingDecision`, o assento da decisão sempre tem ao menos um
 * `decide` legal. Bot × bot em decks legais gerados do catálogo real (uma
 * Legend por partida, 32 Legends, seeds fixas); `playMatch` lança "expected
 * one seat to act" se alguma decisão ficar sem resposta.
 */
import { describe, expect, it } from "vitest";
import { heuristicBot, playMatch } from "@/lib/sim/ai";
import {
  deckListToConfig,
  getCardCatalog,
  hasRulesScript,
  cardRulesSupport,
  validateDeck,
  legendChampionTags,
  type DeckList,
} from "@/lib/sim/cards";
import type { CardDefinitionMap } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";

const catalog = getCardCatalog();
const LEGENDS = 32;
const MAX_STEPS = 500;

/** LCG fixa: o gerador de deck não usa Math.random. */
function lcg(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const isModal = (name: string) =>
  JSON.stringify(CARD_SCRIPTS[name]?.effect ?? null).includes('"chooseMode"');

function randomDeck(legendName: string, seed: number): DeckList | undefined {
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

const legends = catalog
  .filter((card) => card.type === "legend" && cardRulesSupport(card))
  .map((card) => card.name);

describe("a pending decision always has a legal answer (#598)", () => {
  it("has enough Legends to cover", () => {
    expect(legends.length).toBeGreaterThanOrEqual(LEGENDS);
  });

  it(`plays ${LEGENDS} generated-deck matches without a decision left unanswerable`, () => {
    let played = 0;
    for (let i = 0; played < LEGENDS && i < legends.length * 2; i++) {
      const a = randomDeck(legends[i % legends.length]!, 1000 + i);
      const b = randomDeck(legends[(i + 1) % legends.length]!, 5000 + i);
      if (a === undefined || b === undefined) continue;
      const first = deckListToConfig(a, catalog);
      const second = deckListToConfig(b, catalog);
      const defs: CardDefinitionMap = { ...second.defs, ...first.defs };
      const result = playMatch(
        { seed: 7 + i, mode: "duel", players: { p1: first.config, p2: second.config } },
        defs,
        { p1: heuristicBot, p2: heuristicBot },
        { maxSteps: MAX_STEPS, botSeed: 3 },
      );
      expect(result.steps).toBeGreaterThan(0);
      played++;
    }
    expect(played).toBe(LEGENDS);
  }, 600_000);
});
