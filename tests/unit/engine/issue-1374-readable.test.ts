/**
 * #1374: a leitura rápida de `readable` tem de dar o mesmo resultado de
 * `current` também quando o draft cria objetos comuns (fora dos drafts) e os
 * muda depois na mesma receita. Em partidas geradas, o hash final tem de ser o
 * mesmo usando o `readable` real e usando `current` em seu lugar.
 */

import { describe, expect, it, vi } from "vitest";
import type * as AiModule from "@/lib/sim/ai";
import type * as CardsModule from "@/lib/sim/cards";
import type * as EngineModule from "@/lib/sim/engine";

const SEEDS = [52006, 52004, 52005] as const;

interface PlayedGame {
  readonly finished: boolean;
  readonly steps: number;
  readonly hash: string;
}

async function playWithCurrent(useCurrent: boolean): Promise<PlayedGame[]> {
  vi.resetModules();
  if (useCurrent) {
    vi.doMock("@/lib/sim/engine/readable", async () => {
      const actual = await vi.importActual<typeof import("@/lib/sim/engine/readable")>(
        "@/lib/sim/engine/readable",
      );
      const immer = await vi.importActual<typeof import("immer")>("immer");
      return {
        ...actual,
        readable: <T extends object>(state: T): T =>
          immer.isDraft(state as object) ? (immer.current(state as never) as T) : state,
      };
    });
  } else {
    vi.doUnmock("@/lib/sim/engine/readable");
  }
  const ai = (await import("@/lib/sim/ai")) as typeof AiModule;
  const cards = (await import("@/lib/sim/cards")) as typeof CardsModule;
  const engine = (await import("@/lib/sim/engine")) as typeof EngineModule;
  return SEEDS.map((seed) => {
    const [a, b] = cards.catalogDeckPool(seed, 2);
    const { config, defs } = cards.catalogMatch(seed, a!, b!);
    const result = ai.playMatch(
      config,
      defs,
      { p1: ai.heuristicBot, p2: ai.heuristicBot },
      { maxSteps: 2_000, botSeed: seed },
    );
    return {
      finished: result.finished,
      steps: result.steps,
      hash: engine.hashState(result.state),
    };
  });
}

describe("issue #1374: readable matches current in generated matches", () => {
  it("gives the same final hash and length with readable or current, including seed 52006", async () => {
    const fast = await playWithCurrent(false);
    const current = await playWithCurrent(true);
    for (let i = 0; i < SEEDS.length; i += 1) {
      const label = `seed ${SEEDS[i]}`;
      expect(fast[i]!.finished, label).toBe(true);
      expect(current[i]!.finished, label).toBe(true);
      expect(fast[i]!.steps, label).toBe(current[i]!.steps);
      expect(fast[i]!.hash, label).toBe(current[i]!.hash);
    }
    expect(fast[0]!.steps, "seed 52006").toBe(122);
  }, 120_000);
});
