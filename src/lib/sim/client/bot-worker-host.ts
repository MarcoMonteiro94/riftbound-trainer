/**
 * A lógica do worker do bot, sem `self`: recebe um pedido e devolve a
 * resposta. `bot-worker.ts` liga isto ao `postMessage`; os testes chamam
 * direto. Pode ler o relógio (o orçamento de tempo mora aqui, não em `ai`).
 */

import type { Bot, DeterminizePool } from "@/lib/sim/ai";
import { DEFAULT_RULES, type CardDefinitionMap } from "@/lib/sim/engine";
import {
  botForLevel,
  fromWireInput,
  type BotLevel,
  type BotWorkerRequest,
  type BotWorkerResponse,
} from "./bot-protocol";

export interface BotWorkerHost {
  /** `init` não responde; `choose` devolve a jogada ou o erro. */
  handle(request: BotWorkerRequest): BotWorkerResponse | null;
}

export interface BotWorkerHostOptions {
  /** Fábrica do bot (os testes observam quantos são criados). */
  readonly createBot?: typeof botForLevel;
}

export function createBotWorkerHost(options: BotWorkerHostOptions = {}): BotWorkerHost {
  const create = options.createBot ?? botForLevel;
  // Um bot por nível a partida inteira: o Master reaproveita o plano do turno.
  const bots = new Map<BotLevel, Bot>();
  let defs: CardDefinitionMap | null = null;
  let pool: DeterminizePool | undefined;
  let seed = 0;
  return {
    handle(request) {
      if (request.type === "init") {
        defs = request.defs;
        pool = request.pool;
        seed = request.seed ?? 0;
        bots.clear();
        return null;
      }
      try {
        const input = fromWireInput(request.input, defs, DEFAULT_RULES);
        // Cada nível roda com o orçamento definido em `createBot` (iterações);
        // os níveis de busca recebem o pool público e as definições completas.
        let bot = bots.get(request.level);
        if (bot === undefined) {
          bot = create(request.level, seed, {
            pool,
            defs: defs ?? input.defs,
            now: () => performance.now(),
          });
          // Sem `init`, as definições mudam a cada pedido: o bot não é guardado.
          if (defs !== null) bots.set(request.level, bot);
        }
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
