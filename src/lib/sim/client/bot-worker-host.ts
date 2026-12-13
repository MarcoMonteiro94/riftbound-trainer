/**
 * A lógica do worker do bot, sem `self`: recebe um pedido e devolve a
 * resposta. `bot-worker.ts` liga isto ao `postMessage`; os testes chamam
 * direto. Pode ler o relógio (o orçamento de tempo mora aqui, não em `ai`).
 */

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
  return {
    handle(request) {
      if (request.type === "init") {
        defs = request.defs;
        return null;
      }
      try {
        const bot = botForLevel(request.level);
        const intent = bot.choose(fromWireInput(request.input, defs, DEFAULT_RULES));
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
