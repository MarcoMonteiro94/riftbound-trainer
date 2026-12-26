/**
 * Níveis de dificuldade (#130, calibrados em decks reais na #602):
 * `createBot(level, seed, options)` monta o bot de cada nível.
 *
 * ## Play vs Bot (#1500)
 *
 * O jogo usa `createPracticeBot`: Easy, Normal e Hard são os de `createBot`; o
 * Master é o planejador de turno (`turn-planner.ts`), com teto de tempo por
 * decisão. `createBot` continua sendo a escada medida pela régua das personas,
 * então o `mestre` dele é o Master anterior (heurística + MCTS); nas arenas
 * (`createArenaBot`) ele se chama `mestre-classic`.
 *
 * | nível     | bot de `createBot`                                          |
 * | --------- | ----------------------------------------------------------- |
 * | `facil`   | heurístico com pesos ruins e ruído alto (`EASY_*`)           |
 * | `normal`  | heurístico com ruído moderado (`LEVEL_NOISE.normal`)        |
 * | `dificil` | heurístico com ruído + MCTS no teto de 0,8 s                |
 * | `mestre`  | heurístico sem ruído + MCTS no teto de 1,5 s                |
 *
 * ## Calibração (#602)
 *
 * O orçamento antigo foi medido só nos decks sintéticos: em decks reais o
 * MCTS ficava lento (> 100 s em algumas partidas) e ainda perdia para o
 * heurístico com poucas iterações. Os níveis agora são calibrados no catálogo
 * (`pnpm ai:arena --deck-pool=catalog`, ≥ 40 partidas alternando assentos):
 * o ruído do heurístico separa `facil` < `normal` < `dificil` < `mestre`
 * (≥ 60% de vitória para cada nível sobre o anterior) e a busca de `dificil`/
 * `mestre` roda num teto de tempo com fallback conservador: o primeiro
 * candidato do heurístico (o preferido) só é trocado quando outro candidato
 * tem média claramente melhor com amostra mínima. Assim o p95 por jogada fica
 * ≤ 1,5 s em `dificil` e ≤ 3 s em `mestre` em decks reais, sem piorar a força.
 *
 * ## Orçamento
 *
 * `facil`/`normal` não buscam (< 1 ms por jogada). `dificil`/`mestre` usam o
 * caminho rápido de `legalIntents`/`applyIntent` (#126) e param em
 * `iterations` ou em `LEVEL_TIME_BUDGETS` (o relógio é injetado pelo host via
 * `now`; sem `now`, a busca é determinista e para em `iterations`).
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
import { createTurnPlanner, TURN_PLANNER_BUDGETS } from "./turn-planner";
import { DEFAULT_VALUE_MODEL } from "./value-weights";

export const BOT_LEVELS = ["facil", "normal", "dificil", "mestre"] as const;
export type BotLevel = (typeof BOT_LEVELS)[number];

export function isBotLevel(value: unknown): value is BotLevel {
  return typeof value === "string" && (BOT_LEVELS as readonly string[]).includes(value);
}

/** Teto de iterações de MCTS por decisão dos níveis que buscam. */
export const LEVEL_BUDGETS = Object.freeze({ dificil: 4, mestre: 8 }) satisfies Partial<
  Record<BotLevel, number>
>;

/** Horizonte (intents simulados por iteração) de cada nível que busca. */
export const LEVEL_ROLLOUT_DEPTH = Object.freeze({ dificil: 1, mestre: 2 });

/**
 * Ruído (amplitude na nota do heurístico) de cada nível; `facil` também usa
 * `EASY_WEIGHTS`/`EASY_NOISE`. Calibrado em decks reais na arena: cada nível
 * vence o anterior em ≥ 60% de 40 partidas (`--deck-pool=catalog --alternate`).
 */
export const LEVEL_NOISE = Object.freeze({ facil: 20, normal: 8, dificil: 4, mestre: 0 });

/**
 * Teto de tempo (ms) por decisão dos níveis que buscam, aplicado pelo host
 * (worker/arena): a busca para no teto e usa o que visitou. Os valores deixam
 * folga para o p95 de 1,5 s (`dificil`) e 3 s (`mestre`) com decks reais.
 */
export const LEVEL_TIME_BUDGETS = Object.freeze({ dificil: 800, mestre: 1500 }) satisfies Partial<
  Record<BotLevel, number>
>;

/** O "fácil": o heurístico com pesos piores e ruído na nota de cada intent. */
export const EASY_WEIGHTS = Object.freeze({
  ...DEFAULT_HEURISTIC_WEIGHTS,
  point: 2,
  conquer: 2,
  hold: 2,
  damageTrade: 0.3,
  reaction: 0.5,
}) satisfies typeof DEFAULT_HEURISTIC_WEIGHTS;
export const EASY_NOISE = 20;

/** Concentra o orçamento curto em quatro candidatos, sempre com o favorito do heurístico base primeiro. */
function searchCandidates(input: BotInput, bot: Bot): readonly IntentInput[] {
  const legal = input.legal.filter((intent) => intent.type !== "concede");
  if (legal.length === 0) return input.legal;
  // #743: standalone Rune Adds are never a plan (payments carry their own payWith).
  const actionable = legal.filter((intent) => intent.type !== "activateRune");
  const remaining = actionable.length > 0 ? actionable : legal;
  const first = bot.choose(input);
  if (remaining.length === 1) return [first];
  const candidates: IntentInput[] = [first];
  let rest = remaining.filter((intent) => intent !== first);
  while (candidates.length < 4 && rest.length > 0) {
    const next = bot.choose({ ...input, legal: rest });
    candidates.push(next);
    rest = rest.filter((intent) => intent !== next);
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
  /** Teto de tempo por decisão (ms); o host passa junto com `now`. */
  readonly timeLimitMs?: number;
  /** Relógio monotônico injetado pelo host (worker/arena); ver `mctsBot`. */
  readonly now?: () => number;
}

function inner(level: BotLevel, options: CreateBotOptions): Bot {
  const noise = LEVEL_NOISE[level];
  const base =
    level === "facil"
      ? createHeuristicBot(EASY_WEIGHTS, { noise: EASY_NOISE, name: level })
      : noise > 0
        ? createHeuristicBot(DEFAULT_HEURISTIC_WEIGHTS, { noise, name: level })
        : heuristicBot;
  if (level === "facil" || level === "normal") return base;
  const { pool, defs } = options;
  if (!pool || !defs) {
    throw new Error(`createBot: level "${level}" needs a card pool and the card definitions`);
  }
  const timeLimitMs =
    options.timeLimitMs ?? (options.now === undefined ? undefined : LEVEL_TIME_BUDGETS[level]);
  const search = mctsBot({
    iterations: LEVEL_BUDGETS[level],
    rolloutDepth: LEVEL_ROLLOUT_DEPTH[level],
    pool,
    defs,
    name: level,
    rolloutBot: heuristicBot,
    conservative: true,
    overrideMargin: 0.15,
    minVisits: 3,
    ...(timeLimitMs === undefined ? {} : { timeLimitMs }),
    ...(options.now === undefined ? {} : { now: options.now }),
  });
  return {
    name: level,
    choose(input) {
      // Um horizonte curto não chega ao resultado de trocar a mão inicial.
      // A heurística avalia essa escolha diretamente pelo custo das cartas.
      if (
        input.legal.some((intent) => SETUP_INTENTS.has(intent.type)) ||
        input.view.pendingDecision !== null
      ) {
        return base.choose(input);
      }
      // Os candidatos saem do próprio heurístico do nível: o primeiro é a
      // escolha dele, e o MCTS conservador só troca com vantagem clara.
      return search.choose({ ...input, legal: searchCandidates(input, base) });
    },
  };
}

/** Passos de setup (battlefield, ordem, mulligan): a heurística decide direto. */
const SETUP_INTENTS: ReadonlySet<string> = new Set([
  "mulligan",
  "chooseBattlefield",
  "chooseTurnOrder",
]);

function assertLevel(level: BotLevel, seed: number): void {
  if (!isBotLevel(level)) throw new Error(`createBot: unknown level "${String(level)}"`);
  if (!Number.isInteger(seed)) throw new Error("createBot: seed must be an integer");
}

/** Mistura a seed do bot ao rng da decisão (que já depende do assento e do `seq`). */
function seeded(input: BotInput, seed: number): BotInput {
  return { ...input, rng: botRng(seed, input.seat, nextUint32(input.rng).value) };
}

export function createBot(level: BotLevel, seed: number, options: CreateBotOptions = {}): Bot {
  assertLevel(level, seed);
  const bot = inner(level, options);
  return {
    name: level,
    choose: (input) => bot.choose(seeded(input, seed)),
  };
}

/**
 * O Master do Play vs Bot (#1500): jogadas simuladas por decisão e teto de
 * tempo (só com o relógio do host). O teto deixa o p95 por jogada em até 3 s
 * no worker, também num processador 4x mais lento, longe dos 5 s do runner.
 */
export const PRACTICE_MASTER = Object.freeze({
  budget: TURN_PLANNER_BUDGETS.medium,
  timeLimitMs: 2_000,
});

/**
 * A força medida do planejador (#1499, `docs/ai-levels.md`), igual no Master e
 * nas personas contra pessoas: a nota aprendida somada aos pesos à mão e os
 * ataques que o heurístico deixa fora.
 */
export const PLANNER_STRENGTH = Object.freeze({
  value: DEFAULT_VALUE_MODEL,
  valueWeight: 0.5,
  attackCandidates: true,
  empowerCandidates: true,
  idleGear: 8,
});

/**
 * O bot que o Play vs Bot joga. Guarde a instância durante a partida: o Master
 * reaproveita o plano do turno entre as decisões.
 */
export function createPracticeBot(
  level: BotLevel,
  seed: number,
  options: CreateBotOptions = {},
): Bot {
  assertLevel(level, seed);
  if (level !== "mestre") return createBot(level, seed, options);
  const { pool, defs, now } = options;
  if (!pool || !defs) {
    throw new Error(`createBot: level "${level}" needs a card pool and the card definitions`);
  }
  const planner = createTurnPlanner({
    pool,
    defs,
    budget: PRACTICE_MASTER.budget,
    ...PLANNER_STRENGTH,
    name: level,
    timeLimitMs: options.timeLimitMs ?? PRACTICE_MASTER.timeLimitMs,
    ...(now === undefined ? {} : { now }),
  });
  const master = {
    name: level,
    choose: (input: BotInput) => planner.choose(seeded(input, seed)),
    lastDecision: () => planner.lastDecision(),
  };
  return master;
}

/** Nome do Master anterior nas ferramentas de medição. */
export const CLASSIC_MASTER = "mestre-classic";
export type ArenaLevel = BotLevel | typeof CLASSIC_MASTER;

export function isArenaLevel(value: unknown): value is ArenaLevel {
  return value === CLASSIC_MASTER || isBotLevel(value);
}

/** O bot de uma arena: os níveis como o jogo os joga, mais o Master anterior. */
export function createArenaBot(
  level: ArenaLevel,
  seed: number,
  options: CreateBotOptions = {},
): Bot {
  if (level !== CLASSIC_MASTER) return createPracticeBot(level, seed, options);
  const classic = createBot("mestre", seed, options);
  return { name: CLASSIC_MASTER, choose: (input) => classic.choose(input) };
}
