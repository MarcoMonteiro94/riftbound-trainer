import { describe, expect, it } from "vitest";
import { createArenaBot, heuristicBot } from "@/lib/sim/ai";
import { playTurn, poolOf, POSITION_DEFS, POSITIONS } from "./position-bank";

// Sem `now` o planejador não usa relógio: o resultado não depende da velocidade da máquina.
const SEEDS = [1, 2, 3];

const solves = (
  position: (typeof POSITIONS)[number],
  seed: number,
  name: "mestre" | "heuristic",
) => {
  const game = position.setup();
  const bot =
    name === "heuristic"
      ? heuristicBot
      : createArenaBot("mestre", seed, { pool: poolOf(game), defs: POSITION_DEFS });
  const { before, after, sources } = playTurn(game, bot, seed);
  // Uma simulação quebrada cairia no heurístico sem aviso: a busca tem de ter rodado.
  if (name === "mestre" && sources.length > 1) expect(sources).toContain("plan");
  return position.solved(before, after);
};

describe("position bank (#1499)", () => {
  it.each(POSITIONS)("the engine proves the answer: $name", (position) => {
    for (const [line, expected] of [
      [position.right, true],
      [position.wrong, false],
    ] as const) {
      const game = position.setup();
      const before = game.state;
      line(game);
      expect(position.solved(before, game.state)).toBe(expected);
    }
  });

  it.each(POSITIONS)(
    "Master $name",
    (position) => {
      for (const seed of SEEDS) {
        expect(solves(position, seed, "mestre"), `seed ${seed}`).toBe(true);
      }
    },
    60_000,
  );

  // Lista fixa do que o heurístico erra. Vazia: as posições simples ainda não o separam do Master.
  it("knows which positions the heuristic misses", () => {
    const missed = POSITIONS.filter((position) => !solves(position, 1, "heuristic"));
    expect(missed.map((position) => position.name)).toEqual([]);
  });
});
