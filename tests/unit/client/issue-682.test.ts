import { describe, expect, it } from "vitest";
import {
  createBotRunner,
  createMatchController,
  createPacedRunner,
  practiceMatchSetup,
  DEFAULT_PRACTICE_DECKS,
} from "@/lib/sim/client";
import { DEFAULT_RULES, prospectiveCost, projectState } from "@/lib/sim/engine";
import type { GameState } from "@/lib/sim/engine";

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Highest numeric suffix among ids drawn from `nextInstance` (cards, chain, triggers…). */
function maxCounter(state: GameState): number {
  let max = -1;
  for (const m of JSON.stringify(state).matchAll(/"(?:c|ch|tr|dl|dc|pv)(\d+)"/g))
    max = Math.max(max, Number(m[1]));
  return max;
}

describe("#682: the id counter and the projected view", () => {
  // The reported seed, interactive setup vs. the easy bot; a passive human who resolves and passes.
  it.each([2369245042, 785945846])(
    "seed %i: nextInstance stays above every id and pricing the view never throws",
    async (seed) => {
      const { config, defs, rules } = practiceMatchSetup(seed, DEFAULT_PRACTICE_DECKS);
      const controller = createMatchController({
        config: { ...config, setup: "interactive" },
        defs,
        rules,
        viewer: "p1",
      });
      const runner = createPacedRunner(createBotRunner("facil", { defs, pool: controller.pool }), {
        skip: () => true,
      });
      controller.attachBot("p2", runner, { botSeed: seed });
      for (let step = 0; step < 400; step++) {
        const legal = controller.legalIntents("p1").filter((i) => i.type !== "concede");
        const move =
          legal.find((i) => i.type === "mulligan" && i.cardIds.length === 0) ??
          legal.find((i) => i.type === "startGame") ??
          legal.find((i) => i.type === "passPriority") ??
          legal[0];
        if (!move) {
          if (!controller.isBotThinking()) break;
          await tick();
          continue;
        }
        controller.dispatch(move);
        const state = controller.getState();
        expect(state.nextInstance).toBeGreaterThan(maxCounter(state));
        // What PlayTable does for every card of the viewer, on the projected view.
        const view = projectState(state, "p1");
        for (const card of Object.values(view.cards)) {
          const def = defs[card.defId];
          if (def && card.owner === "p1")
            expect(() =>
              prospectiveCost(view, "p1", card.id, def, defs, DEFAULT_RULES),
            ).not.toThrow();
        }
      }
      runner.dispose();
    },
    60_000,
  );
});
