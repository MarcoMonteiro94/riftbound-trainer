/**
 * Fumaça dos decks de torneio (#1231): os 8 decks do catálogo jogam
 * bot × bot contra Annie e Garen no nível normal, com seeds fixas, até o fim,
 * sem travar e sem conceder. O lote completo (todos os níveis, vitórias contra
 * os starters, tempo por decisão e cartas nunca jogadas) é `pnpm ai:tournament`.
 */

import { describe, expect, it } from "vitest";
import { createBot, playMatch } from "@/lib/sim/ai";
import {
  STARTER_DECKS,
  TOURNAMENT_DECKS,
  starterDeckConfig,
  starterDefinitions,
  tournamentDeckConfig,
  tournamentDeckDefinitions,
  type TournamentDeck,
} from "@/lib/sim/cards";
import type { CardDefinitionMap, GameConfigInput } from "@/lib/sim/engine";

const MAX_STEPS = 2_000;

function starters() {
  return Object.fromEntries(
    STARTER_DECKS.map((deck) => [deck.id, { deck, config: starterDeckConfig(deck) }]),
  ) as Record<
    string,
    { deck: (typeof STARTER_DECKS)[number]; config: ReturnType<typeof starterDeckConfig> }
  >;
}

function match(
  tournament: TournamentDeck,
  starterConfig: ReturnType<typeof starterDeckConfig>,
  seed: number,
  tournamentSeat: "p1" | "p2",
): { config: GameConfigInput; defs: CardDefinitionMap } {
  const tournamentConfig = tournamentDeckConfig(tournament);
  const players =
    tournamentSeat === "p1"
      ? { p1: tournamentConfig, p2: starterConfig }
      : { p1: starterConfig, p2: tournamentConfig };
  const defs: CardDefinitionMap = {
    ...starterDefinitions(),
    ...tournamentDeckDefinitions(tournament),
  };
  return { config: { seed, mode: "duel", players }, defs };
}

describe("tournament decks bot × bot (#1231)", () => {
  const starterMap = starters();

  it.each(TOURNAMENT_DECKS.map((deck, index) => [deck.name, deck, index] as const))(
    "%s finishes against Annie and Garen at normal",
    (_name, deck, index) => {
      for (const [starterIndex, starterId] of (["annie", "garen"] as const).entries()) {
        const seed = 1231 + index * 10 + starterIndex;
        const seat = (index + starterIndex) % 2 === 0 ? "p1" : "p2";
        const { config, defs } = match(deck, starterMap[starterId]!.config, seed, seat);
        const result = playMatch(
          config,
          defs,
          { p1: createBot("normal", seed), p2: createBot("normal", seed + 1) },
          { maxSteps: MAX_STEPS, botSeed: seed },
        );
        expect(result.finished, `${deck.name} vs ${starterId} (seed ${seed})`).toBe(true);
        expect(result.winner, `${deck.name} vs ${starterId}`).not.toBeNull();
        expect(result.steps).toBeLessThanOrEqual(MAX_STEPS);
        expect(result.log.some((intent) => intent.type === "concede")).toBe(false);
      }
    },
    300_000,
  );
});
