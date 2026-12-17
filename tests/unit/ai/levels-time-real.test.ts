/**
 * Tempo por jogada dos níveis de busca no worker (#602): em decks reais do
 * catálogo, o p95 de `dificil` fica ≤ 1,5 s e o de `mestre` ≤ 3 s. O relógio
 * mora no worker (`bot-worker-host.ts`), então o teste mede por lá.
 */

import { describe, expect, it } from "vitest";
import { botInput, botRng, heuristicBot, poolFromConfig } from "@/lib/sim/ai";
import { toWireInput, type BotWorkerRequest } from "@/lib/sim/client/bot-protocol";
import { createBotWorkerHost } from "@/lib/sim/client/bot-worker-host";
import { catalogDeckPool, catalogMatch } from "@/lib/sim/cards";
import {
  applyIntent,
  createGame,
  legalIntents,
  SEATS,
  type CardDefinitionMap,
  type IntentInput,
} from "@/lib/sim/engine";

function p95(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)] ?? 0;
}

describe("search levels keep the per-move time budget on real decks (#602)", () => {
  it("measures p95 per move in the worker with catalog decks", () => {
    const pool = catalogDeckPool(1, 24);
    const { config, defs } = catalogMatch(11, pool[0]!, pool[1]!);
    let state = createGame(config, defs);
    const samples: { input: ReturnType<typeof botInput>; defs: CardDefinitionMap }[] = [];
    for (let step = 0; step < 160 && samples.length < 4; step++) {
      if (state.status.kind === "finished") break;
      const legal = {
        p1: legalIntents(state, "p1", defs, undefined, { trusted: true }),
        p2: legalIntents(state, "p2", defs, undefined, { trusted: true }),
      };
      const seat = SEATS.find((candidate) =>
        legal[candidate].some((intent) => intent.type !== "concede"),
      );
      if (!seat) break;
      const input = botInput(state, seat, defs, {
        rng: botRng(11, seat, state.seq),
        legal: legal[seat],
      });
      const playable = legal[seat].filter((intent) => intent.type !== "concede");
      if (
        step > 20 &&
        playable.length > 4 &&
        !playable.some((intent) => intent.type === "mulligan") &&
        step % 15 === 0
      ) {
        samples.push({ input, defs });
      }
      const intent: IntentInput = heuristicBot.choose(input);
      state = applyIntent(state, intent, defs, undefined, { trusted: true }).state;
    }
    expect(samples.length).toBeGreaterThanOrEqual(3);

    const host = createBotWorkerHost();
    const searchPool = poolFromConfig(config);
    host.handle({ type: "init", defs, pool: searchPool, seed: 11 });
    const measure = (level: "dificil" | "mestre") => {
      const times: number[] = [];
      for (const [index, sample] of samples.entries()) {
        const request: BotWorkerRequest = {
          type: "choose",
          id: index,
          level,
          input: toWireInput(sample.input, false),
        };
        const started = performance.now();
        const response = host.handle(request);
        times.push(performance.now() - started);
        expect(response?.type, `${level} sample ${index}`).toBe("intent");
      }
      return p95(times);
    };
    expect(measure("dificil")).toBeLessThanOrEqual(1_500);
    expect(measure("mestre")).toBeLessThanOrEqual(3_000);
  }, 180_000);
});
