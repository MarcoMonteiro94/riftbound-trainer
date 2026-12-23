import { describe, expect, it } from "vitest";
import { heuristicBot, playMatch } from "@/lib/sim/ai";
import { randomMatch } from "./fixtures/random-match";

/**
 * #599: Rumble × Lux com decks legais de cartas scriptadas e o bot heurístico
 * (o caso do relato levou 127 s). A meta é < 15 s por partida inteira; cada
 * seed é uma partida diferente com combates grandes.
 */
describe("Rumble × Lux, bot heurístico (#599)", () => {
  const legends = ["Rumble - Mechanized Menace", "Lux - Light of Demacia"] as const;

  it.each([1, 3, 4])(
    "seed %i termina em menos de 15 s e é reproduzível",
    (seed) => {
      const { config, defs } = randomMatch(legends, seed, undefined, "crowded");
      const play = () =>
        playMatch(
          config,
          defs,
          { p1: heuristicBot, p2: heuristicBot },
          { maxSteps: 2_000, botSeed: 5 },
        );
      const start = performance.now();
      const first = play();
      const elapsed = performance.now() - start;
      expect(first.finished).toBe(true);
      expect(elapsed).toBeLessThan(15_000);
      expect(play().log).toEqual(first.log);
    },
    90_000,
  );
});
