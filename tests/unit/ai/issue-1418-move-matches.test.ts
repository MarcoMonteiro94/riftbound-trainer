/**
 * #1418: partidas sorteadas com decks cheios das cartas que movem com destino
 * escolhido terminam sem erro nem trava, e o destino nunca é perguntado na
 * resolução (355.4).
 */
import { describe, expect, it } from "vitest";
import { heuristicBot, playMatch, randomBot, type Bot } from "@/lib/sim/ai";
import {
  cardRulesSupport,
  deckListToConfig,
  legendChampionTags,
  validateDeck,
} from "@/lib/sim/cards";
import type { CardDefinitionMap } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { catalog, lcg, randomDeck, supportedLegends } from "./support/generated-deck";

const MATCHES = 60;
const MAX_STEPS = 3_000;

const moves = (card: (typeof catalog)[number]) =>
  JSON.stringify(CARD_SCRIPTS[card.name] ?? null).includes('"to":"chosen"') &&
  cardRulesSupport(card);

/** The generated deck of `legend`, with up to 3 copies of every card that moves. */
function moveDeck(legendName: string, seed: number) {
  const base = randomDeck(legendName, seed);
  if (base === undefined) return undefined;
  const legend = catalog.find((card) => card.name === legendName)!;
  const identity = new Set(legend.domains);
  const tags = legendChampionTags(legend);
  const movers = catalog.filter(
    (card) =>
      moves(card) &&
      card.domains.every((domain) => identity.has(domain)) &&
      (card.supertype !== "signature" || card.tags.some((tag) => tags.includes(tag))),
  );
  if (movers.length < 3) return undefined;
  const next = lcg(seed + 17);
  const mainDeck = movers
    .filter((card) => card.supertype !== "champion")
    .map((card) => ({ name: card.name, count: card.supertype === "signature" ? 1 : 3 }));
  let total = 1 + mainDeck.reduce((sum, entry) => sum + entry.count, 0);
  const rest = base.mainDeck.filter((entry) => !mainDeck.some((move) => move.name === entry.name));
  for (const entry of [...rest].sort(() => next() - 0.5)) {
    if (total >= 40) break;
    const count = Math.min(entry.count, 40 - total);
    mainDeck.push({ name: entry.name, count });
    total += count;
  }
  const list = { ...base, mainDeck };
  return validateDeck(list, catalog).length === 0 ? list : undefined;
}

describe("matches with decks full of moving cards (#1418)", () => {
  it(`plays ${MATCHES} matches to the end`, () => {
    const legends = supportedLegends.filter((name, index) => moveDeck(name, index) !== undefined);
    expect(legends.length).toBeGreaterThanOrEqual(4);
    let played = 0;
    let chosen = 0;
    const late: string[] = [];
    const counting = (bot: Bot): Bot => ({
      name: bot.name,
      choose(input) {
        const decision = input.view.pendingDecision;
        if (decision?.kind === "chooseLocation" && decision.params.move === true) {
          chosen++;
          // Asked by the executor, with a card resolving (and nothing being put on
          // the Chain, which is when a trigger chooses, 355.5.b): the old moment.
          const { resolvingItem, items } = input.view.chain;
          if (resolvingItem != null && !items.some((item) => item.status === "pending")) {
            late.push(String(decision.id));
          }
        }
        return bot.choose(input);
      },
    });
    for (let i = 0; played < MATCHES && i < MATCHES * 4; i++) {
      const a = moveDeck(legends[i % legends.length]!, 2000 + i);
      const b = moveDeck(legends[(i + 3) % legends.length]!, 9000 + i);
      if (a === undefined || b === undefined) continue;
      const first = deckListToConfig(a, catalog);
      const second = deckListToConfig(b, catalog);
      const defs: CardDefinitionMap = { ...second.defs, ...first.defs };
      const bot = i % 20 === 0 ? heuristicBot : randomBot;
      const result = playMatch(
        { seed: 11 + i, mode: "duel", players: { p1: first.config, p2: second.config } },
        defs,
        { p1: counting(bot), p2: counting(bot) },
        { maxSteps: MAX_STEPS, botSeed: i },
      );
      expect(result.finished, `match ${i}: no end after ${result.steps} steps`).toBe(true);
      played++;
    }
    expect(played).toBe(MATCHES);
    expect(chosen).toBeGreaterThan(20);
    expect(late).toEqual([]);
  }, 600_000);
});
