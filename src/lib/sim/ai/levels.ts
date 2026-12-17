/**
 * Níveis de dificuldade (#130): `createBot(level, seed, options)` monta o bot de cada
 * nível sobre os que já existem.
 *
 * | nível     | bot                                                         |
 * | --------- | ----------------------------------------------------------- |
 * | `facil`   | heurístico com pesos piores e ruído nas notas               |
 * | `normal`  | heurístico (`heuristicBot`, pesos padrão, sem ruído)        |
 * | `dificil` | MCTS com orçamento baixo (`LEVEL_BUDGETS.dificil`)          |
 * | `mestre`  | MCTS com orçamento alto (`LEVEL_BUDGETS.mestre`)            |
 *
 * ## Orçamento
 *
 * `facil`/`normal` não buscam (< 1 ms por jogada na arena). `dificil` usa 8
 * iterações com profundidade 8 (~0,64 s por jogada) e `mestre` 16 iterações
 * com profundidade 12 (~1,36 s por jogada), medidos na arena com os decks
 * sintéticos e seeds fixas (detalhes e taxa de vitória no PR da #130). O
 * orçamento é em iterações (o engine não lê o relógio), com o caminho rápido
 * de `legalIntents`/`applyIntent` (#126) dentro das simulações; o `dificil`
 * fica abaixo de 1 s por jogada.
 *
 * ## Seed
 *
 * `seed` é a seed do bot (não a da partida), o segundo argumento de
 * `createBot(level, seed, options)`. Ela é misturada ao `rng` que o host
 * entrega em cada decisão (`botRng`): mesma seed e mesma entrada, mesma
 * escolha; seeds diferentes, ruído e buscas diferentes. O nível nunca lê mais
 * do que o `BotInput`.
 */

import type { CardDefinitionMap, IntentInput } from "@/lib/sim/engine";
import { nextUint32 } from "@/lib/sim/engine";
import { botRng, type Bot, type BotInput } from "./bot";
import type { DeterminizePool } from "./determinize";
import { createHeuristicBot, DEFAULT_HEURISTIC_WEIGHTS, heuristicBot } from "./heuristic";
import { mctsBot } from "./mcts";

export const BOT_LEVELS = ["facil", "normal", "dificil", "mestre"] as const;
export type BotLevel = (typeof BOT_LEVELS)[number];

export function isBotLevel(value: unknown): value is BotLevel {
  return typeof value === "string" && (BOT_LEVELS as readonly string[]).includes(value);
}

/** Iterações de MCTS por decisão dos níveis que buscam. */
export const LEVEL_BUDGETS = Object.freeze({ dificil: 8, mestre: 16 }) satisfies Partial<
  Record<BotLevel, number>
>;

/** Horizonte (intents simulados por iteração) de cada nível que busca. */
export const LEVEL_ROLLOUT_DEPTH = Object.freeze({ dificil: 8, mestre: 12 });

/** O "fácil": o heurístico com pesos piores e ruído na nota de cada intent. */
export const EASY_WEIGHTS = Object.freeze({
  ...DEFAULT_HEURISTIC_WEIGHTS,
  point: 2,
  conquer: 2,
  hold: 2,
  damageTrade: 0.3,
  reaction: 0.5,
}) satisfies typeof DEFAULT_HEURISTIC_WEIGHTS;
export const EASY_NOISE = 4;

/** Concentra o orçamento curto em quatro candidatos, incluindo o favorito do v1. */
function searchCandidates(input: BotInput): readonly IntentInput[] {
  if (input.view.pendingDecision) return input.legal;
  let remaining = input.legal.filter((intent) => intent.type !== "concede");
  if (remaining.length <= 4) return input.legal;
  const candidates: IntentInput[] = [];
  while (candidates.length < 4) {
    const next = heuristicBot.choose({ ...input, legal: remaining });
    candidates.push(next);
    remaining = remaining.filter((intent) => intent !== next);
  }
  return candidates;
}

export interface CreateBotOptions {
  /**
   * As cartas que podem estar nas zonas ocultas de cada assento
   * (`poolFromConfig` somente quando as listas são públicas/conhecidas).
   * Para o oponente, use apenas a lista conhecida ou um pool de hipóteses;
   * nunca derive este pool de zonas ocultas do estado real.
   * Obrigatório em `dificil` e `mestre`.
   */
  readonly pool?: DeterminizePool;
  /** Definições de toda carta do `pool`. Obrigatório em `dificil` e `mestre`. */
  readonly defs?: CardDefinitionMap;
}

function inner(level: BotLevel, options: CreateBotOptions): Bot {
  switch (level) {
    case "facil":
      return createHeuristicBot(EASY_WEIGHTS, { noise: EASY_NOISE, name: "facil" });
    case "normal":
      return heuristicBot;
    case "dificil":
    case "mestre": {
      const { pool, defs } = options;
      if (!pool || !defs) {
        throw new Error(`createBot: level "${level}" needs a card pool and the card definitions`);
      }
      const search = mctsBot({
        iterations: LEVEL_BUDGETS[level],
        rolloutDepth: LEVEL_ROLLOUT_DEPTH[level],
        pool,
        defs,
        name: level,
        rolloutBot: heuristicBot,
      });
      return {
        name: level,
        choose(input) {
          // Um horizonte curto não chega ao resultado de trocar a mão inicial.
          // A heurística avalia essa escolha diretamente pelo custo das cartas.
          if (input.legal.some((intent) => SETUP_INTENTS.has(intent.type))) {
            return heuristicBot.choose(input);
          }
          return search.choose({ ...input, legal: searchCandidates(input) });
        },
      };
    }
  }
}

/** Passos de setup (battlefield, ordem, mulligan): a heurística decide direto. */
const SETUP_INTENTS: ReadonlySet<string> = new Set([
  "mulligan",
  "chooseBattlefield",
  "chooseTurnOrder",
]);

export function createBot(level: BotLevel, seed: number, options: CreateBotOptions = {}): Bot {
  if (!isBotLevel(level)) throw new Error(`createBot: unknown level "${String(level)}"`);
  if (!Number.isInteger(seed)) throw new Error("createBot: seed must be an integer");
  const bot = inner(level, options);
  return {
    name: level,
    choose(input) {
      // Mistura a seed do bot ao rng da decisão (que já depende do assento e do `seq`).
      const mixed = botRng(seed, input.seat, nextUint32(input.rng).value);
      return bot.choose({ ...input, rng: mixed });
    },
  };
}
