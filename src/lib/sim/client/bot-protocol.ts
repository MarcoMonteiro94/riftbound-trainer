/**
 * Protocolo entre o client e o Web Worker do bot. Tudo que cruza o
 * `postMessage` é dado estruturado (sem funções): `EngineRules` tem funções,
 * então não viaja; o worker usa `DEFAULT_RULES`. As definições das cartas
 * (`defs`) são dados e vão uma vez, na mensagem `init`; cada pedido leva só a
 * projeção do assento, os intents legais e o rng do bot.
 */

import {
  BOT_LEVELS,
  createPracticeBot,
  isBotLevel,
  visibleDefs,
  type Bot,
  type BotInput,
  type BotLevel,
  type CreateBotOptions,
  type DeterminizePool,
} from "@/lib/sim/ai";
import type { CardDefinitionMap, IntentInput, RngState, Seat, GameState } from "@/lib/sim/engine";

export { BOT_LEVELS, isBotLevel, type BotLevel };

/** O bot do nível pedido, com o seed e o contexto público de busca quando houver. */
export function botForLevel(level: BotLevel, seed = 0, options: CreateBotOptions = {}): Bot {
  return createPracticeBot(level, seed, options);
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
  | {
      readonly type: "init";
      readonly defs: CardDefinitionMap;
      /** O pool público da partida: obrigatório nos níveis que buscam. */
      readonly pool?: DeterminizePool;
      readonly seed?: number;
    }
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
