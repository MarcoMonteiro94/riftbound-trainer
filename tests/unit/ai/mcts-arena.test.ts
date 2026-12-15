/**
 * Critério de força do bot v2 (#129): com 500 iterações, `mctsBot` vence o
 * `heuristicBot` em pelo menos 60% de 50 partidas com seeds fixas (assentos
 * alternados, decks sintéticos).
 *
 * A busca usa o caminho rápido `trusted` de #126 (ver `mcts.ts`), mas a arena
 * completa continua pesada (~27 min de CPU por partida na máquina de
 * referência) e não entra no CI (#246): a decisão foi manter o teste opt-in e
 * não adicionar uma arena curta ao CI enquanto a taxa medida (56% em 50
 * partidas com orçamento reduzido) não ficar acima de 60% com folga. Roda com
 * `MCTS_ARENA=1`:
 *
 *   MCTS_ARENA=1 pnpm exec vitest run tests/unit/ai/mcts-arena.test.ts
 *
 * Ajustes: `MCTS_ARENA_GAMES` (50), `MCTS_ARENA_ITERATIONS` (500),
 * `MCTS_ARENA_DEPTH` (rolloutDepth, 10) e `MCTS_ARENA_ROLLOUT` (`random` ou
 * `heuristic`, padrão `random`).
 */

import { expect, it } from "vitest";
import { heuristicBot, mctsBot, playMatch, poolFromConfig, randomBot } from "@/lib/sim/ai";
import { DECK_DEFS, duelConfigF2 } from "@/lib/sim/client/fixtures/decks";

const number = (name: string, fallback: number) => Number(process.env[name] ?? fallback);

it.skipIf(process.env.MCTS_ARENA !== "1")(
  "mctsBot beats heuristicBot in at least 60% of fixed-seed matches",
  () => {
    const games = number("MCTS_ARENA_GAMES", 50);
    const iterations = number("MCTS_ARENA_ITERATIONS", 500);
    const rolloutDepth = number("MCTS_ARENA_DEPTH", 10);
    const rolloutBot = process.env.MCTS_ARENA_ROLLOUT === "heuristic" ? heuristicBot : randomBot;
    const maxSteps = 2_000;
    let wins = 0;
    for (let seed = 1; seed <= games; seed++) {
      const config = duelConfigF2(seed);
      const seat = seed % 2 === 1 ? "p1" : "p2";
      const bot = mctsBot({
        iterations,
        rolloutDepth,
        rolloutBot,
        pool: poolFromConfig(config),
        defs: DECK_DEFS,
      });
      const bots = seat === "p1" ? { p1: bot, p2: heuristicBot } : { p1: heuristicBot, p2: bot };
      const result = playMatch(config, DECK_DEFS, bots, { maxSteps, botSeed: 12 });
      expect(result.finished, `seed ${seed}`).toBe(true);
      expect(result.log.some((intent) => intent.type === "concede")).toBe(false);
      if (result.winner === seat) wins++;
    }
    expect(wins / games).toBeGreaterThanOrEqual(0.6);
  },
  24 * 60 * 60 * 1000,
);
