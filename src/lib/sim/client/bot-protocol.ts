/**
 * Protocolo entre o client e o Web Worker do bot. Tudo que cruza o
 * `postMessage` é dado estruturado (sem funções): `EngineRules` tem funções,
 * então não viaja; o worker usa `DEFAULT_RULES`. As definições das cartas
 * (`defs`) são dados e vão uma vez, na mensagem `init`; cada pedido leva só a
 * projeção do assento, os intents legais e o rng do bot.
 */

import { heuristicBot, randomBot, visibleDefs, type Bot, type BotInput } from "@/lib/sim/ai";
import type { CardDefinitionMap, IntentInput, RngState, Seat, GameState } from "@/lib/sim/engine";

/** Nível do bot: qual estratégia joga o assento. */
export type BotLevel = "random" | "heuristic";

export const BOT_LEVELS: readonly BotLevel[] = ["random", "heuristic"];

export function botForLevel(level: BotLevel): Bot {
  return level === "heuristic" ? heuristicBot : randomBot;
}

/** O `BotInput` na forma que viaja: sem `rules` e, com `init`, sem `defs`. */
export interface WireBotInput {
  readonly view: GameState;
  readonly seat: Seat;
  readonly legal: readonly IntentInput[];
  readonly rng: RngState;
  /** Só presente quando o worker não recebeu `init` com as definições. */
  readonly defs?: CardDefinitionMap;
}

export type BotWorkerRequest =
  | { readonly type: "init"; readonly defs: CardDefinitionMap }
  | {
      readonly type: "choose";
      readonly id: number;
      readonly level: BotLevel;
      readonly input: WireBotInput;
    };

export type BotWorkerResponse =
  | { readonly type: "intent"; readonly id: number; readonly intent: IntentInput }
  | { readonly type: "error"; readonly id: number; readonly message: string };

export function toWireInput(input: BotInput, withDefs: boolean): WireBotInput {
  const wire = { view: input.view, seat: input.seat, legal: input.legal, rng: input.rng };
  return withDefs ? { ...wire, defs: input.defs } : wire;
}

/** Reconstrói o `BotInput` no worker; `known` são as definições do `init`. */
export function fromWireInput(
  wire: WireBotInput,
  known: CardDefinitionMap | null,
  rules: BotInput["rules"],
): BotInput {
  const defs = wire.defs ?? (known ? visibleDefs(wire.view, known) : {});
  return { view: wire.view, seat: wire.seat, legal: wire.legal, defs, rules, rng: wire.rng };
}
