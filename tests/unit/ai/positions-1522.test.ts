import { describe, expect, it } from "vitest";
import { createTurnPlanner, PLANNER_STRENGTH } from "@/lib/sim/ai";
import { playPosition, poolOf, POSITIONS_1522, type PlannerPosition } from "./positions-1522";

/** O planejador que joga contra pessoas; sem relógio, a escolha é determinista. */
function solves(position: PlannerPosition, variant: number): boolean {
  const game = position.setup(variant);
  const planner = createTurnPlanner({
    pool: poolOf(game),
    defs: game.defs,
    budget: 480,
    ...PLANNER_STRENGTH,
  });
  const { before, after } = playPosition(position, game, planner, 1);
  return position.solved(before, after);
}

describe.each(POSITIONS_1522.map((position) => [position.name, position] as const))(
  "position (#1522): %s",
  (_, position) => {
    const variants = Array.from({ length: position.variants }, (_, variant) => variant);

    it.each(variants)("the engine proves the answer, hands %i", (variant) => {
      for (const [line, expected] of [
        [position.right, true],
        [position.wrong, false],
      ] as const) {
        const game = position.setup(variant);
        const before = game.state;
        line(game);
        expect(position.solved(before, game.state)).toBe(expected);
      }
    });

    // Falha esperada: quando o planejador passar a acertar, o `pending` sai da posição.
    const planner = position.pending === undefined ? it : it.fails;
    planner.each(variants)(
      "planner against people, hands %i",
      (variant) => {
        expect(solves(position, variant)).toBe(true);
      },
      60_000,
    );
  },
);
