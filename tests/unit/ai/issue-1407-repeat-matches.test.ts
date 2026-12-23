/**
 * #1407: 60 partidas sorteadas com decks cheios de cartas com [Repeat] (as
 * escolhas da repetição feitas ao jogar) terminam sem erro nem trava.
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
import { catalog, lcg, randomDeck, supportedLegends } from "./support/generated-deck";

const MATCHES = 60;
const MAX_STEPS = 3_000;

const isRepeatSpell = (card: (typeof catalog)[number]) =>
  card.type === "spell" && JSON.stringify(card).includes("[Repeat") && cardRulesSupport(card);

/** The random bot, but taking the Repeat cost whenever it is offered. */
const eagerBot: Bot = {
  name: "eager-repeat",
  choose(input) {
    const decision = input.view.pendingDecision;
    if (decision?.kind === "yesNo" && decision.params.keyword === "repeat") {
      const yes = input.legal.find((intent) => intent.type === "decide" && intent.answer === true);
      if (yes !== undefined) return yes;
    }
    return randomBot.choose(input);
  },
};

/** The generated deck of `legend`, with up to 3 copies of every [Repeat] spell it can run. */
function repeatDeck(legendName: string, seed: number) {
  const base = randomDeck(legendName, seed);
  if (base === undefined) return undefined;
  const legend = catalog.find((card) => card.name === legendName)!;
  const identity = new Set(legend.domains);
  const tags = legendChampionTags(legend);
  const spells = catalog.filter(
    (card) =>
      isRepeatSpell(card) &&
      card.domains.every((domain) => identity.has(domain)) &&
      (card.supertype !== "signature" || card.tags.some((tag) => tags.includes(tag))),
  );
  if (spells.length < 3) return undefined;
  const next = lcg(seed + 17);
  const mainDeck = spells.map((card) => ({
    name: card.name,
    count: card.supertype === "signature" ? 1 : 3,
  }));
  let total = 1 + mainDeck.reduce((sum, entry) => sum + entry.count, 0);
  const rest = base.mainDeck.filter(
    (entry) => !mainDeck.some((spell) => spell.name === entry.name),
  );
  for (const entry of [...rest].sort(() => next() - 0.5)) {
    if (total >= 40) break;
    const count = Math.min(entry.count, 40 - total);
    mainDeck.push({ name: entry.name, count });
    total += count;
  }
  const list = { ...base, mainDeck };
  return validateDeck(list, catalog).length === 0 ? list : undefined;
}

describe("matches with decks full of [Repeat] spells (#1407)", () => {
  it(`plays ${MATCHES} matches to the end`, () => {
    const legends = supportedLegends.filter((name, index) => repeatDeck(name, index) !== undefined);
    expect(legends.length).toBeGreaterThanOrEqual(4);
    let played = 0;
    let repeated = 0;
    const counting = (bot: Bot): Bot => ({
      name: bot.name,
      choose(input) {
        if (input.view.pendingDecision?.params.execution !== undefined) repeated++;
        return bot.choose(input);
      },
    });
    for (let i = 0; played < MATCHES && i < MATCHES * 4; i++) {
      const a = repeatDeck(legends[i % legends.length]!, 2000 + i);
      const b = repeatDeck(legends[(i + 3) % legends.length]!, 9000 + i);
      if (a === undefined || b === undefined) continue;
      const first = deckListToConfig(a, catalog);
      const second = deckListToConfig(b, catalog);
      const defs: CardDefinitionMap = { ...second.defs, ...first.defs };
      const bot = i % 20 === 0 ? heuristicBot : eagerBot;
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
    // The additional executions were really chosen, not only declined.
    expect(repeated).toBeGreaterThan(20);
  }, 600_000);
});
