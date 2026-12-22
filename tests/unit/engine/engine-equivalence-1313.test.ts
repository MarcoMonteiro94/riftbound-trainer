import { describe, expect, it } from "vitest";
import baseline from "./fixtures/engine-equivalence-1313.json";
import {
  equivalenceGame,
  EQUIVALENCE_BASE_SEED,
  EQUIVALENCE_GAMES,
} from "../../../tools/engine-equivalence";

/**
 * #1313: amostra da equivalência contra a main. O fixture foi gravado na main
 * antes de qualquer otimização (200 partidas, hashes de cada passo da lista de
 * jogadas legais e do estado); aqui uma amostra cobre os dois assentos, todos
 * os decks de torneio e seeds espalhadas. As 200 partidas rodam no script
 * (`tools/engine-equivalence.ts`).
 */
const SAMPLE = [0, 1, 2, 3, 4, 5, 6, 7, 100, 101, 198, 199];

describe("engine equivalence against main (#1313)", () => {
  it("recorded baseline covers 200 finished games with fixed seeds", () => {
    expect(baseline.baseSeed).toBe(EQUIVALENCE_BASE_SEED);
    expect(baseline.games).toHaveLength(EQUIVALENCE_GAMES);
    expect(baseline.games.every((game) => game.finished)).toBe(true);
    expect(new Set(baseline.games.map((game) => game.index)).size).toBe(EQUIVALENCE_GAMES);
  });

  it("sample games produce the same per-step legal lists and states", () => {
    for (const index of SAMPLE) {
      const expected = baseline.games.find((game) => game.index === index);
      expect(expected, `baseline game ${index}`).toBeDefined();
      expect(equivalenceGame(index), `game ${index}`).toEqual(expected);
    }
  }, 180_000);
});
