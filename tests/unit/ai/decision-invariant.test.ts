/**
 * #598: com `pendingDecision`, o assento da decisão sempre tem ao menos um
 * `decide` legal. Bot × bot em decks legais gerados do catálogo real (uma
 * Legend por partida, 32 Legends, seeds fixas); `playMatch` lança "expected
 * one seat to act" se alguma decisão ficar sem resposta.
 */
import { describe, expect, it } from "vitest";
import { heuristicBot, playMatch } from "@/lib/sim/ai";
import { deckListToConfig } from "@/lib/sim/cards";
import type { CardDefinitionMap } from "@/lib/sim/engine";
import { catalog, randomDeck, supportedLegends } from "./support/generated-deck";

const LEGENDS = 32;
const MAX_STEPS = 500;

const legends = supportedLegends;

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
