import { describe, expect, it } from "vitest";
import { createArenaBot, heuristicBot } from "@/lib/sim/ai";
import { playTurn, poolOf, POSITION_DEFS, POSITIONS } from "./position-bank";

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

  it.each(POSITIONS.filter((position) => !position.pending))(
    "Master $name",
    (position) => {
      for (const seed of SEEDS) {
        expect(solves(position, seed, "mestre"), `seed ${seed}`).toBe(true);
      }
    },
    60_000,
  );

  // Falha esperada: quando o Master passar a acertar, o `pending` sai da posição.
  it.fails.each(POSITIONS.filter((position) => position.pending))(
    "Master does not yet: $name",
    (position) => {
      for (const seed of SEEDS) {
        expect(solves(position, seed, "mestre"), `seed ${seed}`).toBe(true);
      }
    },
    60_000,
  );

  it("the heuristic waits for a unit of its own before First Mate", () => {
    const position = POSITIONS.find((entry) => entry.name.startsWith("plays its own unit before"))!;
    for (const seed of SEEDS) {
      expect(solves(position, seed, "heuristic"), `seed ${seed}`).toBe(true);
    }
  });

  it("reports the heuristic on the same bank", () => {
    const missed = POSITIONS.filter((position) => !solves(position, 1, "heuristic"));
    console.log(
      "heuristic misses:",
      missed.map((position) => position.name),
    );
  });
});
