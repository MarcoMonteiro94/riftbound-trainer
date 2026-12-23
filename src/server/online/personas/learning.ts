/**
 * Aprendizado das personas (#1318), só no modo rápido: testa uma variação
 * pequena de um peso contra a versão atual e só a aceita se ela vencer com
 * folga em duas amostras separadas.
 *
 * - Cada par de partidas usa a mesma seed (mesmo embaralho e mesmo RNG por
 *   assento) e troca quem joga a variação. Com pesos que não mudam nenhuma
 *   jogada, as duas partidas são idênticas e se anulam (detectado e largado
 *   cedo).
 * - Aceita só se o limite inferior do IC95% (Wilson) da taxa de vitórias da
 *   variação passar de 50% nas seeds de ajuste E de novo em seeds de
 *   confirmação nunca usadas no ajuste. Parar cedo só rejeita, nunca aceita.
 * - O peso nunca sai da faixa do estilo.
 *
 * Puro: sem relógio, arquivo ou rede. Quem chama pode guardar e devolver
 * resultados já jogados (`cache`) e pedir para parar (`shouldStop`).
 */

import type { Persona } from "./catalog";
import { playPersonaFastMatch } from "./fast";
import { deterministicDraw, stableHash32 } from "./hash";
import type { PersonaPlayer } from "./planner-player";
import { PERSONA_PLANNER_BUDGET } from "./planner-player";
import { PRACTICE_GAMES, personaErrorRate } from "./practice";
import {
  PERSONA_STYLES,
  PERSONA_WEIGHT_KEYS,
  roundWeight,
  type PersonaWeightKey,
  type PersonaWeights,
} from "./style";

export const LEARNING_Z = 1.959963984540054;
/** Passo da variação, como fração da largura da faixa do peso. */
export const LEARNING_STEP = 0.25;
/** Pares idênticos seguidos antes de largar a variação por não mudar nada. */
export const LEARNING_IDENTICAL_PAIRS = 8;
/** Partidas antes de poder largar uma variação claramente pior. */
export const LEARNING_FUTILITY_GAMES = 24;

export interface Interval {
  readonly low: number;
  readonly high: number;
}

export function wilsonInterval(wins: number, games: number): Interval {
  if (games <= 0) return { low: 0, high: 1 };
  const p = wins / games;
  const z2 = LEARNING_Z * LEARNING_Z;
  const denom = 1 + z2 / games;
  const centre = (p + z2 / (2 * games)) / denom;
  const half = (LEARNING_Z * Math.sqrt((p * (1 - p)) / games + z2 / (4 * games * games))) / denom;
  return { low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

export interface Variation {
  readonly key: PersonaWeightKey;
  readonly from: number;
  readonly to: number;
  readonly weights: PersonaWeights;
}

function variationId(variation: Variation): string {
  return `${variation.key}:${variation.to}`;
}

/**
 * Uma mudança pequena em um peso, sorteada por persona + seed + rodada. Com
 * `tried` (o que já foi recusado contra os mesmos pesos), sorteia de novo até
 * achar uma inédita, se ainda houver.
 */
export function proposeVariation(
  persona: Persona,
  current: PersonaWeights,
  seed: number,
  round: number,
  tried: ReadonlySet<string> = new Set(),
): Variation {
  const draw = (attempt: number): Variation => {
    const { ranges } = PERSONA_STYLES[persona.styleId];
    const salt = `${persona.id}:${seed}:${round}${attempt === 0 ? "" : `:${attempt}`}`;
    const key =
      PERSONA_WEIGHT_KEYS[
        Math.floor(deterministicDraw(`learn:${salt}`, "key") * PERSONA_WEIGHT_KEYS.length)
      ]!;
    const [min, max] = ranges[key];
    const step = (max - min) * LEARNING_STEP;
    const direction = deterministicDraw(`learn:${salt}`, "dir") < 0.5 ? -1 : 1;
    const from = current[key];
    let to = roundWeight(Math.min(max, Math.max(min, from + direction * step)));
    if (to === from) to = roundWeight(Math.min(max, Math.max(min, from - direction * step)));
    return { key, from, to, weights: { ...current, [key]: to } };
  };
  const first = draw(0);
  for (let attempt = 0; attempt < 64; attempt += 1) {
    const variation = attempt === 0 ? first : draw(attempt);
    if (!tried.has(variationId(variation))) return variation;
  }
  return first;
}

export type LearningPhase = "tune" | "confirm";

export interface LearningGameSpec {
  readonly persona: Persona;
  readonly deckId: string;
  readonly current: PersonaWeights;
  readonly candidate: PersonaWeights;
  readonly errorRate: number;
  readonly seed: number;
  readonly round: number;
  readonly phase: LearningPhase;
  readonly pair: number;
  /** Assento que joga a variação nesta partida. */
  readonly candidateSeat: "p1" | "p2";
  readonly budget: number;
}

export interface LearningGameResult {
  /** `null`: a partida não terminou (conta como derrota da variação). */
  readonly candidateWon: boolean | null;
  /** Impressão das jogadas: igual nas duas do par quando a variação não muda nada. */
  readonly logHash: string;
}

export interface LearningCache {
  get(key: string): LearningGameResult | undefined;
  put(key: string, result: LearningGameResult): void;
}

function weightsKey(weights: PersonaWeights): string {
  return PERSONA_WEIGHT_KEYS.map((key) => weights[key]).join(",");
}

/** Chave de retomada: tudo o que muda o resultado da partida. */
export function learningGameKey(spec: LearningGameSpec): string {
  return [
    spec.persona.id,
    spec.deckId,
    spec.seed,
    spec.round,
    spec.phase,
    spec.pair,
    spec.candidateSeat,
    spec.budget,
    spec.errorRate.toFixed(6),
    weightsKey(spec.current),
    weightsKey(spec.candidate),
  ].join("|");
}

/** Joga uma partida do aprendizado: variação × versão atual no mesmo deck. */
export function playLearningGame(
  spec: LearningGameSpec,
  player?: PersonaPlayer,
): LearningGameResult {
  // O mesmo id (e, com ele, o mesmo embaralho e RNG) para as duas do par. Os
  // pesos atuais entram no id: depois de um `--apply`, a próxima execução não
  // julga a variação nas mesmas seeds que aprovaram a versão atual.
  const matchId = [
    "learn",
    spec.seed,
    spec.persona.id,
    spec.phase,
    spec.round,
    spec.pair,
    weightsKey(spec.current),
  ].join(":");
  const profile = (weights: PersonaWeights) => ({
    version: 0,
    weights,
    errorRate: spec.errorRate,
  });
  const candidate = profile(spec.candidate);
  const current = profile(spec.current);
  const outcome = playPersonaFastMatch({
    p1: spec.persona,
    p2: spec.persona,
    matchId,
    seed: stableHash32(matchId),
    budget: spec.budget,
    deckIds: { p1: spec.deckId, p2: spec.deckId },
    profiles:
      spec.candidateSeat === "p1" ? { p1: candidate, p2: current } : { p1: current, p2: candidate },
    ...(player === undefined ? {} : { player }),
  });
  return {
    candidateWon: outcome.finished ? outcome.winner === spec.candidateSeat : null,
    logHash: stableHash32(JSON.stringify(outcome.log)).toString(16),
  };
}

export interface LearningSample {
  readonly wins: number;
  readonly games: number;
  readonly unfinished: number;
  /** Pares em que as duas partidas foram idênticas. */
  readonly identicalPairs: number;
  readonly interval: Interval;
}

export interface VariationResult {
  readonly personaId: string;
  readonly round: number;
  readonly key: PersonaWeightKey;
  readonly from: number;
  readonly to: number;
  readonly tune: LearningSample;
  readonly confirm: LearningSample | null;
  readonly accepted: boolean;
  /** Por que parou. */
  readonly outcome:
    | "accepted"
    | "rejected-tune"
    | "rejected-confirm"
    | "no-difference"
    | "clearly-worse"
    | "stopped";
}

export interface LearningOptions {
  /** Partidas de ajuste por variação (pares de 2: arredonda para cima). */
  readonly tuneGames: number;
  readonly confirmGames: number;
  readonly seed: number;
  readonly budget?: number;
  readonly cache?: LearningCache;
  /** `true` interrompe antes da próxima partida (o que foi jogado fica no cache). */
  readonly shouldStop?: () => boolean;
  /** Troca o motor de partida (testes). */
  readonly play?: (spec: LearningGameSpec) => LearningGameResult;
}

interface SampleRun {
  readonly sample: LearningSample;
  readonly end: "full" | "no-difference" | "clearly-worse" | "stopped";
}

function runSample(
  base: Omit<LearningGameSpec, "pair" | "candidateSeat" | "phase">,
  phase: LearningPhase,
  games: number,
  options: LearningOptions,
): SampleRun {
  const pairs = Math.ceil(games / 2);
  let wins = 0;
  let played = 0;
  let unfinished = 0;
  let identicalPairs = 0;
  const sample = (): LearningSample => ({
    wins,
    games: played,
    unfinished,
    identicalPairs,
    interval: wilsonInterval(wins, played),
  });
  const play = options.play ?? ((spec: LearningGameSpec) => playLearningGame(spec));
  for (let pair = 0; pair < pairs; pair += 1) {
    const results: LearningGameResult[] = [];
    for (const candidateSeat of ["p1", "p2"] as const) {
      const spec: LearningGameSpec = { ...base, phase, pair, candidateSeat };
      const key = learningGameKey(spec);
      let result = options.cache?.get(key);
      if (result === undefined) {
        if (options.shouldStop?.() === true) return { sample: sample(), end: "stopped" };
        result = play(spec);
        options.cache?.put(key, result);
      }
      results.push(result);
      played += 1;
      if (result.candidateWon === true) wins += 1;
      if (result.candidateWon === null) unfinished += 1;
    }
    if (results[0]!.logHash === results[1]!.logHash) identicalPairs += 1;
    if (identicalPairs >= LEARNING_IDENTICAL_PAIRS && identicalPairs === pair + 1) {
      return { sample: sample(), end: "no-difference" };
    }
    if (played >= LEARNING_FUTILITY_GAMES && wilsonInterval(wins, played).high < 0.5) {
      return { sample: sample(), end: "clearly-worse" };
    }
  }
  return { sample: sample(), end: "full" };
}

/** Testa uma variação contra os pesos atuais; aceita só com as duas amostras. */
export function testVariation(
  persona: Persona,
  deckId: string,
  current: PersonaWeights,
  variation: Variation,
  round: number,
  options: LearningOptions,
): VariationResult {
  const base = {
    persona,
    deckId,
    current,
    candidate: variation.weights,
    errorRate: personaErrorRate(persona, PRACTICE_GAMES),
    seed: options.seed,
    round,
    budget: options.budget ?? PERSONA_PLANNER_BUDGET,
  };
  const head = {
    personaId: persona.id,
    round,
    key: variation.key,
    from: variation.from,
    to: variation.to,
  };
  const tune = runSample(base, "tune", options.tuneGames, options);
  if (tune.end !== "full" || tune.sample.interval.low <= 0.5) {
    return {
      ...head,
      tune: tune.sample,
      confirm: null,
      accepted: false,
      outcome: tune.end === "full" ? "rejected-tune" : tune.end,
    };
  }
  const confirm = runSample(base, "confirm", options.confirmGames, options);
  const accepted = confirm.end === "full" && confirm.sample.interval.low > 0.5;
  return {
    ...head,
    tune: tune.sample,
    confirm: confirm.sample,
    accepted,
    outcome: accepted ? "accepted" : confirm.end === "stopped" ? "stopped" : "rejected-confirm",
  };
}

export interface LearningRun {
  /** Pesos finais (os de partida se nada foi aceito). */
  readonly weights: PersonaWeights;
  readonly results: readonly VariationResult[];
}

/**
 * Rodadas seguidas de uma persona: cada uma propõe uma variação sobre os pesos
 * atuais (que já incluem as aceitas antes).
 */
export function learnPersona(
  persona: Persona,
  deckId: string,
  start: PersonaWeights,
  firstRound: number,
  rounds: number,
  options: LearningOptions,
  onResult?: (result: VariationResult, weights: PersonaWeights) => void,
): LearningRun {
  let weights = start;
  const results: VariationResult[] = [];
  const tried = new Set<string>();
  for (let round = firstRound; round < firstRound + rounds; round += 1) {
    const variation = proposeVariation(persona, weights, options.seed, round, tried);
    // Com `shouldStop` já verdadeiro, só o que está no cache ainda avança: é
    // assim que um relatório é remontado sem jogar nada.
    const result = testVariation(persona, deckId, weights, variation, round, options);
    if (result.outcome === "stopped" && result.tune.games === 0) break;
    results.push(result);
    tried.add(variationId(variation));
    if (result.accepted) {
      weights = variation.weights;
      tried.clear();
    }
    onResult?.(result, weights);
    if (result.outcome === "stopped") break;
  }
  return { weights, results };
}
