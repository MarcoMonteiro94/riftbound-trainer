/**
 * A lógica do worker do bot, sem `self`: recebe um pedido e devolve a
 * resposta. `bot-worker.ts` liga isto ao `postMessage`; os testes chamam
 * direto. Pode ler o relógio (o orçamento de tempo mora aqui, não em `ai`).
 */

import type { DeterminizePool } from "@/lib/sim/ai";
import { DEFAULT_RULES, type CardDefinitionMap } from "@/lib/sim/engine";
import {
  botForLevel,
  fromWireInput,
  type BotWorkerRequest,
  type BotWorkerResponse,
} from "./bot-protocol";

export interface BotWorkerHost {
  /** `init` não responde; `choose` devolve a jogada ou o erro. */
  handle(request: BotWorkerRequest): BotWorkerResponse | null;
}

export function createBotWorkerHost(): BotWorkerHost {
  let defs: CardDefinitionMap | null = null;
  let pool: DeterminizePool | undefined;
  let seed = 0;
  return {
    handle(request) {
      if (request.type === "init") {
        defs = request.defs;
        pool = request.pool;
        seed = request.seed ?? 0;
        return null;
      }
      try {
        const input = fromWireInput(request.input, defs, DEFAULT_RULES);
        // Cada nível roda com o orçamento definido em `createBot` (iterações);
        // os níveis de busca recebem o pool público e as definições completas.
        const bot = botForLevel(request.level, seed, {
          pool,
          defs: defs ?? input.defs,
          now: () => performance.now(),
        });
        const intent = bot.choose(input);
        return { type: "intent", id: request.id, intent };
      } catch (error) {
        return {
          type: "error",
          id: request.id,
          message: error instanceof Error ? error.message : String(error),
        };
      }
    },
  };
}
