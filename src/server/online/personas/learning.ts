/**
 * Aprendizado das personas (#1318, #1354), só no modo rápido: testa uma
 * variação de 1 ou 2 pesos contra a versão atual e só a aceita se ela vencer
 * com folga em duas amostras separadas.
 *
 * - Antes de jogar, a variação e a versão atual escolhem num conjunto fixo de
 *   posições gravadas; quem muda menos de 5% das escolhas é descartado.
 * - Cada par de partidas usa a mesma seed (mesmo embaralho e mesmo RNG por
 *   assento) e troca quem joga a variação. Par em que cada lado vence uma (ou o
 *   mesmo assento vence as duas) não informa nada: só contam os pares em que a
 *   variação venceu as duas ou perdeu as duas (teste de sinal).
 * - Aceita só com pelo menos 30 pares diferentes e o limite inferior do IC95%
 *   (Wilson) acima de 50% nas seeds de ajuste E de novo em seeds de confirmação
 *   nunca usadas no ajuste. Parar cedo só rejeita, nunca aceita.
 * - O passo começa em metade da faixa do estilo e o peso nunca sai dela.
 *
 * Puro: sem relógio, arquivo ou rede. Quem chama pode guardar e devolver
 * resultados já jogados (`cache`) e pedir para parar (`shouldStop`).
 */

import {
  legalIntents,
  type CardDefinitionMap,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { buildPersonaInput, heuristicPersonaPlayer } from "./behavior";
import type { Persona } from "./catalog";
import { personaFastMatchSetup, playPersonaFastMatch } from "./fast";
import { deterministicDraw, stableHash32 } from "./hash";
import type { PersonaPlayer } from "./planner-player";
import {
  catalogProfile,
  createPlannerBrain,
  drainSearch,
  PERSONA_PLANNER_BUDGET,
} from "./planner-player";
import { PRACTICE_GAMES, personaErrorRate } from "./practice";
import {
  PERSONA_STYLES,
  PERSONA_WEIGHT_KEYS,
  roundWeight,
  type PersonaWeightKey,
  type PersonaWeights,
} from "./style";

export const LEARNING_Z = 1.959963984540054;
/** Passo inicial da variação, como fração da largura da faixa do peso. */
export const LEARNING_STEP = 0.5;
/** Menor passo depois das reduções. */
export const LEARNING_MIN_STEP = 0.125;
/** Recusas (depois de jogadas) para o passo cair pela metade. */
export const LEARNING_REFUSALS_PER_SHRINK = 4;
/** Pares com resultado diferente para uma amostra poder aceitar. */
export const LEARNING_MIN_PAIRS = 30;
/** Pares diferentes antes de poder largar uma variação claramente pior. */
export const LEARNING_FUTILITY_PAIRS = 20;
/** Posições gravadas para o descarte barato. */
export const LEARNING_SCREEN_POSITIONS = 80;
/** Fração mínima de escolhas diferentes para valer jogar a variação. */
export const LEARNING_SCREEN_MIN_CHANGE = 0.05;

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

export interface WeightChange {
  readonly key: PersonaWeightKey;
  readonly from: number;
  readonly to: number;
}

export interface Variation {
  /** Um ou dois pesos. */
  readonly changes: readonly WeightChange[];
  readonly weights: PersonaWeights;
}

function variationId(changes: readonly WeightChange[]): string {
  return changes
    .map((change) => `${change.key}:${change.to}`)
    .sort()
    .join("+");
}

export function describeChanges(changes: readonly WeightChange[]): string {
  return changes.map((change) => `${change.key} ${change.from} -> ${change.to}`).join(", ");
}

/** O passo cai pela metade a cada aceitação e a cada 4 recusas seguidas. */
export function learningStep(accepted: number, refusals: number): number {
  const halvings = accepted + Math.floor(refusals / LEARNING_REFUSALS_PER_SHRINK);
  return Math.max(LEARNING_MIN_STEP, LEARNING_STEP / 2 ** halvings);
}

/**
 * Uma mudança em 1 ou 2 pesos, sorteada por persona + seed + rodada. Com
 * `tried` (o que já foi recusado contra os mesmos pesos), sorteia de novo até
 * achar uma inédita, se ainda houver. Peso de faixa fechada num ponto fica fora.
 */
export function proposeVariation(
  persona: Persona,
  current: PersonaWeights,
  seed: number,
  round: number,
  tried: ReadonlySet<string> = new Set(),
  step: number = LEARNING_STEP,
): Variation {
  const { ranges } = PERSONA_STYLES[persona.styleId];
  const keys = PERSONA_WEIGHT_KEYS.filter((key) => ranges[key][1] > ranges[key][0]);
  const draw = (attempt: number): Variation => {
    const salt = `learn:${persona.id}:${seed}:${round}${attempt === 0 ? "" : `:${attempt}`}`;
    const count = deterministicDraw(salt, "count") < 0.5 ? 1 : 2;
    const pool = [...keys];
    const changes: WeightChange[] = [];
    let weights = current;
    for (let index = 0; index < count && pool.length > 0; index += 1) {
      const at = Math.floor(deterministicDraw(salt, `key${index}`) * pool.length);
      const key = pool.splice(at, 1)[0]!;
      const [min, max] = ranges[key];
      const delta = (max - min) * step * (deterministicDraw(salt, `dir${index}`) < 0.5 ? -1 : 1);
      const from = current[key];
      let to = roundWeight(Math.min(max, Math.max(min, from + delta)));
      if (to === from) to = roundWeight(Math.min(max, Math.max(min, from - delta)));
      changes.push({ key, from, to });
      weights = { ...weights, [key]: to };
    }
    return { changes, weights };
  };
  const first = draw(0);
  for (let attempt = 0; attempt < 64; attempt += 1) {
    const variation = attempt === 0 ? first : draw(attempt);
    if (!tried.has(variationId(variation.changes))) return variation;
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

export interface ScreenResult {
  /** Posições comparadas. */
  readonly positions: number;
  /** Em quantas a escolha mudou. */
  readonly changed: number;
}

export interface LearningCache {
  get(key: string): LearningGameResult | undefined;
  put(key: string, result: LearningGameResult): void;
  getScreen(key: string): ScreenResult | undefined;
  putScreen(key: string, result: ScreenResult): void;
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

export interface ScreenPosition {
  readonly state: GameState;
  readonly defs: CardDefinitionMap;
  readonly seat: Seat;
  readonly matchId: string;
}

/** Jogadas que são escolha de verdade (o planejador ignora runa avulsa). */
export function realChoices(legal: readonly IntentInput[]): number {
  return legal.filter((intent) => intent.type !== "concede" && intent.type !== "activateRune")
    .length;
}

/**
 * Posições em que há o que escolher: pelo menos duas jogadas além de desistir e
 * ativar runa (passar com runas paradas não é escolha) e sem decisão pendente.
 * São gravadas de partidas da persona contra
 * ela mesma pela heurística: não dependem dos pesos testados.
 */
export function recordScreenPositions(
  persona: Persona,
  deckId: string,
  seed: number,
  count = LEARNING_SCREEN_POSITIONS,
): readonly ScreenPosition[] {
  const positions: ScreenPosition[] = [];
  const deckIds = { p1: deckId, p2: deckId };
  for (let game = 0; positions.length < count && game < count; game += 1) {
    const matchId = `screen:${seed}:${persona.id}:${deckId}:${game}`;
    const found: Omit<ScreenPosition, "defs">[] = [];
    let seen = 0;
    const outcome = playPersonaFastMatch({
      p1: persona,
      p2: persona,
      matchId,
      seed: stableHash32(matchId),
      deckIds,
      player: heuristicPersonaPlayer,
      onStep: (seat, _intent, state) => {
        if (state.status.kind === "playing" && state.pendingDecision === null) {
          // Uma em cada três, para cobrir a partida inteira.
          if (seen % 3 === 0) found.push({ state, seat, matchId });
          seen += 1;
        }
        return false;
      },
    });
    for (const position of found) {
      if (positions.length >= count) break;
      const legal = legalIntents(position.state, position.seat, outcome.defs);
      if (realChoices(legal) < 2) continue;
      positions.push({ ...position, defs: outcome.defs });
    }
  }
  return positions;
}

/** A escolha da persona, sem erro, numa posição gravada. */
function screenChoice(
  persona: Persona,
  deckId: string,
  position: ScreenPosition,
  weights: PersonaWeights,
  budget: number,
): string {
  const { config } = personaFastMatchSetup(persona, persona, 0, { p1: deckId, p2: deckId });
  const brain = createPlannerBrain(persona, {
    matchId: position.matchId,
    profile: { ...catalogProfile(persona), weights, errorRate: 0 },
    ownDeck: config.players[position.seat],
    budget,
  });
  const input = buildPersonaInput(position.state, position.seat, position.defs, persona, {
    matchId: position.matchId,
  });
  return JSON.stringify(drainSearch(brain.search(input)));
}

export type ScreenFunction = (
  persona: Persona,
  deckId: string,
  current: PersonaWeights,
  candidate: PersonaWeights,
) => ScreenResult;

/** O descarte barato sobre posições fixas; guarda as escolhas já calculadas. */
export function createScreen(
  seed: number,
  budget: number = PERSONA_PLANNER_BUDGET,
  count: number = LEARNING_SCREEN_POSITIONS,
): ScreenFunction {
  const recorded = new Map<string, readonly ScreenPosition[]>();
  const choices = new Map<string, string>();
  return (persona, deckId, current, candidate) => {
    const id = `${persona.id}:${deckId}`;
    let positions = recorded.get(id);
    if (positions === undefined) {
      positions = recordScreenPositions(persona, deckId, seed, count);
      recorded.set(id, positions);
    }
    let changed = 0;
    positions.forEach((position, index) => {
      const choose = (weights: PersonaWeights) => {
        const key = `${id}:${index}:${weightsKey(weights)}`;
        let choice = choices.get(key);
        if (choice === undefined) {
          choice = screenChoice(persona, deckId, position, weights, budget);
          choices.set(key, choice);
        }
        return choice;
      };
      if (choose(current) !== choose(candidate)) changed += 1;
    });
    return { positions: positions.length, changed };
  };
}

/** Muda escolhas o bastante para valer a pena jogar. */
export function passesScreen(screen: ScreenResult): boolean {
  return screen.positions > 0 && screen.changed / screen.positions >= LEARNING_SCREEN_MIN_CHANGE;
}

export interface LearningSample {
  /** Partidas vencidas pela variação. */
  readonly wins: number;
  readonly games: number;
  readonly unfinished: number;
  readonly pairs: number;
  /** Pares em que as duas partidas foram idênticas. */
  readonly identicalPairs: number;
  /** Pares em que a variação venceu as duas ou perdeu as duas. */
  readonly differingPairs: number;
  /** Desses, em quantos venceu as duas. */
  readonly pairsWon: number;
  /** IC95% de `pairsWon / differingPairs`. */
  readonly interval: Interval;
}

export interface VariationResult {
  readonly personaId: string;
  readonly round: number;
  readonly changes: readonly WeightChange[];
  /** `null`: parado antes do descarte barato. */
  readonly screen: ScreenResult | null;
  readonly tune: LearningSample;
  readonly confirm: LearningSample | null;
  readonly accepted: boolean;
  /** Por que parou. */
  readonly outcome:
    | "accepted"
    | "discarded"
    | "rejected-tune"
    | "rejected-confirm"
    | "too-few-differences"
    | "clearly-worse"
    | "stopped";
  /**
   * Partidas que ainda faltariam para aceitar, mantidas as taxas observadas;
   * 0 se aceita, `null` se não há o que estimar (nada jogado, nenhum par
   * diferente ou a variação não vence a maioria deles).
   */
  readonly gamesMissing: number | null;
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
  /** Troca o descarte barato; padrão: `createScreen(seed, budget)`. */
  readonly screen?: ScreenFunction;
}

interface SampleRun {
  readonly sample: LearningSample;
  readonly end: "full" | "too-few-differences" | "clearly-worse" | "stopped";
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
  let donePairs = 0;
  let identicalPairs = 0;
  let differingPairs = 0;
  let pairsWon = 0;
  const sample = (): LearningSample => ({
    wins,
    games: played,
    unfinished,
    pairs: donePairs,
    identicalPairs,
    differingPairs,
    pairsWon,
    interval: wilsonInterval(pairsWon, differingPairs),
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
    donePairs += 1;
    if (results[0]!.logHash === results[1]!.logHash) identicalPairs += 1;
    const [first, second] = results.map((result) => result.candidateWon === true);
    if (first === second) {
      differingPairs += 1;
      if (first === true) pairsWon += 1;
    }
    if (differingPairs >= LEARNING_FUTILITY_PAIRS && sample().interval.high < 0.5) {
      return { sample: sample(), end: "clearly-worse" };
    }
    // Só numa amostra que podia aceitar: as menores servem para medir a taxa.
    if (pairs >= LEARNING_MIN_PAIRS && differingPairs + (pairs - donePairs) < LEARNING_MIN_PAIRS) {
      return { sample: sample(), end: "too-few-differences" };
    }
  }
  return {
    sample: sample(),
    end: differingPairs < LEARNING_MIN_PAIRS ? "too-few-differences" : "full",
  };
}

function passes(sample: LearningSample): boolean {
  return sample.differingPairs >= LEARNING_MIN_PAIRS && sample.interval.low > 0.5;
}

/** Menor número de pares diferentes que aceita a proporção `share` (> 0,5). */
function pairsToAccept(share: number): number | null {
  if (!(share > 0.5)) return null;
  for (let pairs = LEARNING_MIN_PAIRS; pairs <= 1_000_000; pairs = Math.ceil(pairs * 1.02) + 1) {
    if (wilsonInterval(Math.round(share * pairs), pairs).low > 0.5) return pairs;
  }
  return null;
}

/** Partidas que faltam, nas duas amostras, com as taxas observadas no ajuste. */
export function gamesMissing(tune: LearningSample, confirm: LearningSample | null): number | null {
  const observed = [tune, confirm].filter((sample) => sample !== null);
  const sum = (pick: (sample: LearningSample) => number) =>
    observed.reduce((total, sample) => total + pick(sample), 0);
  const differing = sum((sample) => sample.differingPairs);
  if (differing === 0) return null;
  const needed = pairsToAccept(sum((sample) => sample.pairsWon) / differing);
  if (needed === null) return null;
  const perSample = 2 * Math.ceil(needed / (differing / sum((sample) => sample.pairs)));
  return Math.max(0, perSample - tune.games) + Math.max(0, perSample - (confirm?.games ?? 0));
}

const EMPTY_SAMPLE: LearningSample = Object.freeze({
  wins: 0,
  games: 0,
  unfinished: 0,
  pairs: 0,
  identicalPairs: 0,
  differingPairs: 0,
  pairsWon: 0,
  interval: Object.freeze({ low: 0, high: 1 }),
});

/** Testa uma variação contra os pesos atuais; aceita só com as duas amostras. */
export function testVariation(
  persona: Persona,
  deckId: string,
  current: PersonaWeights,
  variation: Variation,
  round: number,
  options: LearningOptions,
): VariationResult {
  const budget = options.budget ?? PERSONA_PLANNER_BUDGET;
  const base = {
    persona,
    deckId,
    current,
    candidate: variation.weights,
    errorRate: personaErrorRate(persona, PRACTICE_GAMES),
    seed: options.seed,
    round,
    budget,
  };
  const head = { personaId: persona.id, round, changes: variation.changes };
  const unplayed = { tune: EMPTY_SAMPLE, confirm: null, accepted: false, gamesMissing: null };

  const screenKey = [
    persona.id,
    deckId,
    options.seed,
    budget,
    weightsKey(current),
    weightsKey(variation.weights),
  ].join("|");
  let screen = options.cache?.getScreen(screenKey);
  if (screen === undefined) {
    if (options.shouldStop?.() === true) {
      return { ...head, ...unplayed, screen: null, outcome: "stopped" };
    }
    const run = options.screen ?? createScreen(options.seed, budget);
    screen = run(persona, deckId, current, variation.weights);
    options.cache?.putScreen(screenKey, screen);
  }
  if (!passesScreen(screen)) return { ...head, ...unplayed, screen, outcome: "discarded" };

  const tune = runSample(base, "tune", options.tuneGames, options);
  if (tune.end !== "full" || !passes(tune.sample)) {
    return {
      ...head,
      screen,
      tune: tune.sample,
      confirm: null,
      accepted: false,
      outcome: tune.end === "full" ? "rejected-tune" : tune.end,
      gamesMissing: gamesMissing(tune.sample, null),
    };
  }
  const confirm = runSample(base, "confirm", options.confirmGames, options);
  const accepted = confirm.end === "full" && passes(confirm.sample);
  return {
    ...head,
    screen,
    tune: tune.sample,
    confirm: confirm.sample,
    accepted,
    outcome: accepted ? "accepted" : confirm.end === "full" ? "rejected-confirm" : confirm.end,
    gamesMissing: accepted ? 0 : gamesMissing(tune.sample, confirm.sample),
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
  const run: LearningOptions = {
    ...options,
    screen: options.screen ?? createScreen(options.seed, options.budget),
  };
  let accepted = 0;
  let refusals = 0;
  for (let round = firstRound; round < firstRound + rounds; round += 1) {
    const step = learningStep(accepted, refusals);
    const variation = proposeVariation(persona, weights, options.seed, round, tried, step);
    // Com `shouldStop` já verdadeiro, só o que está no cache ainda avança: é
    // assim que um relatório é remontado sem jogar nada.
    const result = testVariation(persona, deckId, weights, variation, round, run);
    if (result.outcome === "stopped" && result.tune.games === 0) break;
    results.push(result);
    tried.add(variationId(variation.changes));
    if (result.accepted) {
      weights = variation.weights;
      tried.clear();
      accepted += 1;
      refusals = 0;
    } else if (result.tune.games > 0 && result.outcome !== "stopped") {
      // Descartada sem jogar não encolhe o passo: menor mudaria ainda menos.
      refusals += 1;
    }
    onResult?.(result, weights);
    if (result.outcome === "stopped") break;
  }
  return { weights, results };
}

/** Turno do primeiro ataque nunca feito. */
export const NO_ATTACK_TURN = 99;

/**
 * Turno em que `persona` faz o primeiro ataque (Standard Move para um campo que
 * não controla) com os pesos dados, sem erro, contra `opponent`; para medir o
 * estilo (#1354). `NO_ATTACK_TURN` se não atacar até `maxTurns`.
 */
export function firstAttackTurn(
  persona: Persona,
  weights: PersonaWeights,
  opponent: Persona,
  seed: number,
  maxTurns = 10,
): number {
  let turn = NO_ATTACK_TURN;
  const outcome = playPersonaFastMatch({
    p1: persona,
    p2: opponent,
    matchId: `style:${seed}`,
    seed,
    profiles: {
      p1: { version: 1, weights, errorRate: 0 },
      p2: { ...catalogProfile(opponent), errorRate: 0 },
    },
    onStep: (seat, intent, state) => {
      if (state.turn.number > maxTurns) return true;
      if (seat !== "p1" || intent.type !== "standardMove") return false;
      if (intent.destination.kind !== "battlefield") return false;
      const { id } = intent.destination;
      if (state.battlefields.find((field) => field.card === id)?.controller === "p1") return false;
      turn = state.turn.number;
      return true;
    },
  });
  if (outcome.error !== null) throw new Error(outcome.error);
  return turn;
}

export interface StyleComparison {
  readonly seeds: number;
  /** Seeds em que `first` atacou num turno anterior ao de `second`. */
  readonly firstEarlier: number;
  readonly secondEarlier: number;
  readonly ties: number;
  /** IC95% de `firstEarlier` entre as seeds que diferiram (teste de sinal). */
  readonly interval: Interval;
}

/** Resume pares de turnos do primeiro ataque pela mesma regra dos pares. */
export function compareAttackTurns(turns: readonly (readonly [number, number])[]): StyleComparison {
  const firstEarlier = turns.filter(([a, b]) => a < b).length;
  const secondEarlier = turns.filter(([a, b]) => b < a).length;
  return {
    seeds: turns.length,
    firstEarlier,
    secondEarlier,
    ties: turns.length - firstEarlier - secondEarlier,
    interval: wilsonInterval(firstEarlier, firstEarlier + secondEarlier),
  };
}
