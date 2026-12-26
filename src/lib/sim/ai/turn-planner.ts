/**
 * Planejador de turno (#1329): escolhe a sequência inteira do turno próprio
 * (ou uma opção isolada fora dele) com uma nota única, sem ler nada oculto.
 *
 * ## Contrato
 *
 * É um `Bot`: lê só o `BotInput` (a projeção do assento, os intents legais e
 * as definições visíveis). Para simular ele determiniza a própria projeção
 * (`determinize`) com um pool público: nunca olha a mão ou o deck real do
 * oponente, e trocar o conteúdo escondido não muda a escolha. Toda a
 * aleatoriedade vem de `input.rng`, então mesma seed + mesma entrada dão a
 * mesma escolha.
 *
 * ## Turno próprio, chain vazia
 *
 * Busca em feixe sobre sequências de intents nossos até `endTurn`. Em cada
 * nó os candidatos são os melhores K do heurístico que já existe (mais
 * `endTurn`, `passFocus` e `passPriority`); entre nossas jogadas o oponente
 * (ou o passo forçado de chain/showdown) responde pelo heurístico. Sequências
 * que chegam ao mesmo estado contam uma vez. A nota é a do fim do turno:
 * pontos, campos que vão pontuar no próximo Hold, unidades que sobrevivem à
 * melhor resposta visível, cartas na mão e runas gastas à toa (energia não
 * usada no fim do turno). Para os melhores planos, o turno do oponente é
 * simulado com o heurístico sobre a mão sorteada e a nota é confirmada.
 *
 * ## Fora do turno próprio, chain aberta e showdown
 *
 * Mulligan/setup e toda decisão pendente (`pendingDecision`) ficam com o
 * heurístico atual: a projeção não traz o `resume`, então não dá para
 * determinizar e stepar o `decide` (limite conhecido para a #1318). Fora do
 * turno próprio (quando há intents legais), com chain aberta ou em showdown,
 * as opções (as melhores K do heurístico) são comparadas com a mesma nota,
 * resolvendo com o heurístico até um estado estável; a opção que falha na
 * simulação é pulada e vale a melhor das outras; empate, nenhuma opção
 * simulável ou falta de orçamento caem no heurístico.
 *
 * ## Orçamento e pausa
 *
 * O limite é um número de jogadas simuladas (`budget`), não um relógio:
 * cada `applyIntent` simulado consome uma unidade e é um ponto de pausa do
 * gerador (`search`). O host online pode pausar entre jogadas e não travar a
 * CPU dividida do servidor. `choose` apenas drena o gerador.
 *
 * Quem precisa de resposta no prazo (o worker do Play vs Bot, #1500) injeta o
 * relógio (`now`) e um teto por decisão (`timeLimitMs`): a busca no turno usa
 * 60% do teto e a resposta do oponente o resto, como no orçamento de jogadas.
 * Estourado o teto, vale o melhor visto ou o heurístico. Sem `now` a busca é
 * determinista.
 *
 * ## Reaproveitar o plano
 *
 * Depois de escolher, o plano continua guardado com o hash da projeção
 * prevista antes de cada ação seguinte. Se a próxima chamada chegar naquele
 * estado e a ação ainda for legal, ela é seguida sem buscar de novo; se algo
 * mudou, o plano é descartado e o turno é replanejado.
 */

import {
  applyIntent,
  canonicalPayment,
  cardInstanceId,
  getMight,
  hashState,
  hashValue,
  InternalEngineError,
  isIllegalIntentError,
  legalIntents,
  legalIntentSteps,
  nextUint32,
  opponentOf,
  projectState,
  seedRng,
  SEATS,
  type CardDefinitionMap,
  type CardInstanceId,
  type EngineRules,
  type GameState,
  type IntentInput,
  type RngState,
  type Seat,
} from "@/lib/sim/engine";
import { botInput, botRng, type Bot, type BotInput } from "./bot";
import { determinize, DeterminizeError, type DeterminizePool } from "./determinize";
import { heuristicBot } from "./heuristic";
import {
  guardMight,
  NEUTRAL_STYLE_WEIGHTS,
  riskMight,
  styleValue,
  type StyleWeights,
} from "./turn-style";
import { valueFeatures, valueLogit, type ValueModel } from "./value";

const TRUSTED = { trusted: true } as const;
const MAX_AUTO_STEPS = 400;
const MAX_RESPONSE_STEPS = 600;

/** Pesos da nota do fim do turno; #1318 ajusta por persona. */
export interface TurnPlannerWeights extends StyleWeights {
  /** Por ponto de diferença no placar. */
  readonly point: number;
  /** Por campo controlado (diferença nossa − do oponente: o que pontua no próximo Hold). */
  readonly hold: number;
  /** Por Might de unidade nossa que sobrevive à melhor resposta visível (menos o inimigo). */
  readonly unit: number;
  /** Por carta na nossa mão no fim do turno. */
  readonly hand: number;
  /** Penalidade por recurso gerado e não gasto no fim do turno. */
  readonly unusedEnergy: number;
  /** Vitória/derrota encerrada no turno (valor grande). */
  readonly win: number;
  /** Peso da mudança causada pelo turno simulado do oponente. */
  readonly response: number;
  /**
   * Atacar cedo (#1354): por Might de unidade nossa posta em jogo neste turno e
   * por Might movida para um campo que não controlamos. 0 (padrão) não muda nenhuma decisão.
   */
  readonly pressure: number;
}

export const DEFAULT_TURN_PLANNER_WEIGHTS: TurnPlannerWeights = Object.freeze({
  point: 5,
  hold: 4,
  unit: 0.5,
  hand: 0.05,
  unusedEnergy: 0.25,
  win: 1000,
  response: 1,
  pressure: 0,
  ...NEUTRAL_STYLE_WEIGHTS,
});

export interface TurnPlannerOptions {
  /** Cartas que podem estar nas zonas ocultas de cada assento (público/hipóteses). */
  readonly pool: DeterminizePool;
  /** Definições de toda carta do pool e das visíveis. */
  readonly defs: CardDefinitionMap;
  /** Limite de jogadas simuladas por decisão (orçamento, não relógio). */
  readonly budget: number;
  /** Pesos parciais sobre `DEFAULT_TURN_PLANNER_WEIGHTS`. */
  readonly weights?: Partial<TurnPlannerWeights>;
  /** Também candidata os ataques de `attackMoves` (#1499). Padrão `false`. */
  readonly attackCandidates?: boolean;
  /** Também candidata todo `[Empower]` legal, que o heurístico nota abaixo do fim do turno (#1529). Padrão `false`. */
  readonly empowerCandidates?: boolean;
  /** Candidatos por passo (K, os melhores do heurístico). Padrão 3. */
  readonly candidates?: number;
  /** Largura do feixe. Padrão `candidates + 1`. */
  readonly beamWidth?: number;
  /** Planos que têm o turno do oponente simulado. Padrão 2 (mais o guloso). */
  readonly responsePlans?: number;
  /** Vantagem mínima para trocar a 1ª jogada do plano guloso do heurístico. Padrão 1. */
  readonly switchMargin?: number;
  /** Jogadas nossas no máximo por turno. Padrão 24. */
  readonly maxOwnPlays?: number;
  /** Nome do bot. Padrão "planner". */
  readonly name?: string;
  /** Heurístico de candidatos, respostas simuladas e fallback. Padrão `heuristicBot`. */
  readonly heuristic?: Bot;
  /**
   * Pausas também entre os dry runs dos intents legais de cada estado simulado
   * (servidor, fatias curtas). Não muda nenhuma decisão. Padrão `false`: um
   * yield por jogada simulada.
   */
  readonly pauseInLegal?: boolean;
  /** Relógio monotônico injetado pelo host, para `timeLimitMs`. */
  readonly now?: () => number;
  /** Teto de tempo por decisão (ms); só vale com `now`. */
  readonly timeLimitMs?: number;
  /** Nota aprendida por auto-jogo (#1499), somada aos pesos à mão. */
  readonly value?: ValueModel;
  /** Quanto a nota aprendida pesa na soma. Padrão 1. */
  readonly valueWeight?: number;
  /**
   * Desconto, na nota de fim de turno, por Equipment da mão que ainda dava para
   * pagar (#822): a nota aprendida sozinha prefere guardar a carta e as runas,
   * mesmo depois de treinada com esse traço. Padrão 0.
   */
  readonly idleGear?: number;
}

/** Três orçamentos medidos na arena para escolher o do servidor. */
export const TURN_PLANNER_BUDGETS = Object.freeze({
  small: 120,
  medium: 240,
  large: 480,
});

export interface TurnPlannerPause {
  readonly simulatedPlays: number;
  readonly budget: number;
}

/**
 * Por que a busca desistiu e a heurística jogou (#1521). Mulligan, decisões
 * pendentes e jogada única são da heurística por desenho e não entram.
 */
export interface TurnPlannerFallback {
  readonly reason: "determinize" | "engine" | "budget" | "no_plan";
  /** A mensagem do erro, quando houve um. */
  readonly detail?: string;
}

export interface TurnPlannerDecision {
  readonly intent: IntentInput;
  readonly source: "plan" | "reuse" | "heuristic";
  readonly simulatedPlays: number;
  readonly plannedActions: readonly IntentInput[];
  readonly score: number | null;
  readonly budgetExhausted: boolean;
  /** O teto de tempo cortou uma fase da busca antes de o orçamento dela acabar (#1499). */
  readonly timeLimitHit: boolean;
  /** Só quando a busca desistiu e a jogada é da heurística. */
  readonly fallback?: TurnPlannerFallback;
}

export interface TurnPlanner extends Bot {
  /** Gerador da decisão: um yield por jogada simulada (ponto de pausa). */
  search(input: BotInput): Generator<TurnPlannerPause, TurnPlannerDecision, void>;
  /** Última decisão tomada (métricas para arena/relatório). */
  lastDecision(): TurnPlannerDecision | null;
}

interface NormalizedOptions {
  readonly pool: DeterminizePool;
  readonly defs: CardDefinitionMap;
  readonly budget: number;
  readonly weights: TurnPlannerWeights;
  readonly candidates: number;
  readonly beamWidth: number;
  readonly responsePlans: number;
  readonly switchMargin: number;
  readonly maxOwnPlays: number;
  readonly name: string;
  readonly base: Bot;
  readonly pauseInLegal: boolean;
  readonly now: (() => number) | null;
  readonly timeLimitMs: number | null;
  readonly value: ValueModel | null;
  readonly valueWeight: number;
  readonly idleGear: number;
  readonly attackCandidates: boolean;
  readonly empowerCandidates: boolean;
}

function normalize(options: TurnPlannerOptions): NormalizedOptions {
  if (!Number.isInteger(options.budget) || options.budget < 1) {
    throw new Error("createTurnPlanner: budget must be a positive integer");
  }
  const candidates = options.candidates ?? 3;
  if (!Number.isInteger(candidates) || candidates < 1) {
    throw new Error("createTurnPlanner: candidates must be a positive integer");
  }
  const beamWidth = options.beamWidth ?? Math.max(2, candidates + 1);
  if (!Number.isInteger(beamWidth) || beamWidth < 1) {
    throw new Error("createTurnPlanner: beamWidth must be a positive integer");
  }
  const responsePlans = options.responsePlans ?? 2;
  if (!Number.isInteger(responsePlans) || responsePlans < 0) {
    throw new Error("createTurnPlanner: responsePlans must be a non-negative integer");
  }
  const switchMargin = options.switchMargin ?? 1;
  if (typeof switchMargin !== "number" || !Number.isFinite(switchMargin) || switchMargin < 0) {
    throw new Error("createTurnPlanner: switchMargin must be a finite number >= 0");
  }
  const maxOwnPlays = options.maxOwnPlays ?? 24;
  if (!Number.isInteger(maxOwnPlays) || maxOwnPlays < 1) {
    throw new Error("createTurnPlanner: maxOwnPlays must be a positive integer");
  }
  const timeLimitMs = options.timeLimitMs ?? null;
  if (timeLimitMs !== null && !(Number.isFinite(timeLimitMs) && timeLimitMs > 0)) {
    throw new Error("createTurnPlanner: timeLimitMs must be a finite number > 0");
  }
  const weights: TurnPlannerWeights = { ...DEFAULT_TURN_PLANNER_WEIGHTS, ...options.weights };
  for (const [key, value] of Object.entries(weights)) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new Error(`createTurnPlanner: weight ${key} must be a finite number`);
    }
  }
  return {
    pool: options.pool,
    defs: options.defs,
    budget: options.budget,
    weights,
    candidates,
    beamWidth,
    responsePlans,
    switchMargin,
    maxOwnPlays,
    name: options.name ?? "planner",
    pauseInLegal: options.pauseInLegal === true,
    now: options.now ?? null,
    timeLimitMs,
    value: options.value ?? null,
    valueWeight: options.valueWeight ?? 1,
    idleGear: options.idleGear ?? 0,
    attackCandidates: options.attackCandidates === true,
    empowerCandidates: options.empowerCandidates === true,
    base: options.heuristic ?? heuristicBot,
  };
}

/** Chave estável de um intent (ordem das propriedades não importa). */
function intentKey(intent: IntentInput): string {
  const sorted = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(sorted);
    if (value === null || typeof value !== "object") return value;
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, item]) => [key, sorted(item)]),
    );
  };
  return JSON.stringify(sorted(intent));
}

interface Budget {
  used: number;
  limit: number;
  /** Instante (do relógio do host) em que a fase atual acaba; infinito sem teto. */
  deadline: number;
  readonly now: (() => number) | null;
  /** Uma fase parou pelo relógio. */
  timedOut: boolean;
}

/** Acabaram as jogadas simuladas ou o tempo da fase. */
function spent(budget: Budget): boolean {
  if (budget.used >= budget.limit) return true;
  if (budget.now === null || budget.now() < budget.deadline) return false;
  budget.timedOut = true;
  return true;
}

type SimApply =
  | { readonly ok: true; readonly state: GameState }
  | { readonly ok: false; readonly reason: "budget" | "illegal" };

function* applySim(
  state: GameState,
  intent: IntentInput,
  defs: CardDefinitionMap,
  rules: EngineRules,
  budget: Budget,
): Generator<TurnPlannerPause, SimApply, void> {
  if (spent(budget)) return { ok: false, reason: "budget" };
  budget.used += 1;
  yield { simulatedPlays: budget.used, budget: budget.limit };
  try {
    return {
      ok: true,
      state: applyIntent(state, intent, defs, rules, TRUSTED).state,
    };
  } catch (error) {
    if (isIllegalIntentError(error) || error instanceof InternalEngineError) {
      return { ok: false, reason: "illegal" };
    }
    throw error;
  }
}

interface ActingTurn {
  readonly seat: Seat;
  readonly legal: IntentInput[];
}

/** `legalIntents`, pausando entre os dry runs quando `pauseInLegal`. */
function* simLegal(
  state: GameState,
  seat: Seat,
  opts: NormalizedOptions,
  rules: EngineRules,
  budget: Budget,
): Generator<TurnPlannerPause, IntentInput[], void> {
  if (!opts.pauseInLegal) return legalIntents(state, seat, opts.defs, rules, TRUSTED);
  const steps = legalIntentSteps(state, seat, opts.defs, rules, TRUSTED);
  let step = steps.next();
  while (step.done !== true) {
    yield { simulatedPlays: budget.used, budget: budget.limit };
    step = steps.next();
  }
  return step.value;
}

function* actingSeatOf(
  state: GameState,
  opts: NormalizedOptions,
  rules: EngineRules,
  budget: Budget,
): Generator<TurnPlannerPause, ActingTurn | null, void> {
  const legal = {
    p1: yield* simLegal(state, "p1", opts, rules, budget),
    p2: yield* simLegal(state, "p2", opts, rules, budget),
  };
  const acting = SEATS.filter((seat) => legal[seat].some((intent) => intent.type !== "concede"));
  if (
    acting.length === 2 &&
    (state.turn.phase === "battlefield" || state.turn.phase === "mulligan")
  ) {
    return { seat: "p1", legal: legal.p1 };
  }
  if (acting.length !== 1) return null;
  const seat = acting[0]!;
  return { seat, legal: legal[seat] };
}

/** Quem age agora pela máquina de estados, sem calcular intents legais. */
function nextActor(state: GameState): Seat | null {
  if (state.status.kind !== "playing") return null;
  if (state.pendingDecision !== null) return state.pendingDecision.seat;
  if (state.chain.items.length > 0) return state.chain.priority;
  if (state.showdown !== null) return state.showdown.focus;
  return state.turn.turnPlayer;
}

/** Intents legais do provável ator; cai no teste dos dois assentos se preciso. */
function* actingTurn(
  state: GameState,
  opts: NormalizedOptions,
  rules: EngineRules,
  budget: Budget,
): Generator<TurnPlannerPause, ActingTurn | null, void> {
  const guess = nextActor(state);
  if (guess !== null) {
    const legal = yield* simLegal(state, guess, opts, rules, budget);
    if (legal.some((intent) => intent.type !== "concede")) return { seat: guess, legal };
  }
  return yield* actingSeatOf(state, opts, rules, budget);
}

/** Joga um assento com o heurístico (sobre a projeção dele no estado sorteado). */
function heuristicIntent(
  state: GameState,
  acting: ActingTurn,
  opts: NormalizedOptions,
  rules: EngineRules,
  cursor: { rng: RngState },
): { readonly intent: IntentInput; readonly view: GameState } | null {
  const drawn = nextUint32(cursor.rng);
  cursor.rng = drawn.rng;
  const input = botInput(state, acting.seat, opts.defs, {
    rng: botRng(drawn.value, acting.seat, state.seq),
    rules,
    legal: acting.legal,
  });
  try {
    const intent = opts.base.choose(input);
    if (intent.type === "concede" || intent.seat !== acting.seat) return null;
    return { intent, view: input.view };
  } catch {
    return null;
  }
}

interface AutoResult {
  readonly status: "ourDecision" | "finished" | "dead" | "budget";
  readonly state: GameState;
}

/**
 * Avança o turno com o heurístico (nós inclusive em decisões, chain e
 * showdown) até voltar ao nosso Main com a mesa aberta. As ações nossas
 * automáticas entram no plano (`autoSteps`) para o reaproveitar.
 */
function* advanceToOurMain(
  state: GameState,
  seat: Seat,
  opts: NormalizedOptions,
  rules: EngineRules,
  budget: Budget,
  cursor: { rng: RngState },
  autoSteps: PlanStep[],
): Generator<TurnPlannerPause, AutoResult, void> {
  let current = state;
  for (let step = 0; step < MAX_AUTO_STEPS; step++) {
    if (current.status.kind === "finished") return { status: "finished", state: current };
    if (
      current.turn.turnPlayer === seat &&
      current.turn.phase === "main" &&
      current.chain.items.length === 0 &&
      !current.resolving &&
      current.showdown === null &&
      current.pendingDecision === null
    ) {
      return { status: "ourDecision", state: current };
    }
    const acting = yield* actingTurn(current, opts, rules, budget);
    if (acting === null) return { status: "dead", state: current };
    const picked = heuristicIntent(current, acting, opts, rules, cursor);
    if (picked === null) return { status: "dead", state: current };
    const applied = yield* applySim(current, picked.intent, opts.defs, rules, budget);
    if (!applied.ok) {
      return { status: applied.reason === "budget" ? "budget" : "dead", state: current };
    }
    if (acting.seat === seat) {
      autoSteps.push({ action: picked.intent, expectedView: picked.view });
    }
    current = applied.state;
  }
  return { status: "dead", state: current };
}

/** Resolve a decisão/chain/showdown com o heurístico até um estado estável. */
interface StableResult {
  readonly status: "stable" | "finished" | "dead" | "budget";
  readonly state: GameState;
}

function* resolveToStable(
  state: GameState,
  opts: NormalizedOptions,
  rules: EngineRules,
  budget: Budget,
  cursor: { rng: RngState },
): Generator<TurnPlannerPause, StableResult, void> {
  let current = state;
  for (let step = 0; step < MAX_RESPONSE_STEPS; step++) {
    if (current.status.kind === "finished") return { status: "finished", state: current };
    if (
      current.pendingDecision === null &&
      current.chain.items.length === 0 &&
      !current.resolving &&
      current.showdown === null
    ) {
      return { status: "stable", state: current };
    }
    const acting = yield* actingTurn(current, opts, rules, budget);
    if (acting === null) return { status: "dead", state: current };
    const picked = heuristicIntent(current, acting, opts, rules, cursor);
    if (picked === null) return { status: "dead", state: current };
    const applied = yield* applySim(current, picked.intent, opts.defs, rules, budget);
    if (!applied.ok) {
      return { status: applied.reason === "budget" ? "budget" : "dead", state: current };
    }
    current = applied.state;
  }
  return { status: "dead", state: current };
}

/**
 * Pressão de uma jogada nossa, na posição antes dela (#1354): a Might da
 * unidade que entra em jogo, ou a Might do Standard Move para um campo que não
 * controlamos. 0 para qualquer outra jogada.
 */
function pressureMight(
  view: GameState,
  intent: IntentInput,
  opts: NormalizedOptions,
  rules: EngineRules,
): number {
  if (opts.weights.pressure === 0) return 0;
  const { defs } = opts;
  if (intent.type === "playCard") {
    const card = view.cards[cardInstanceId(intent.cardId)];
    const def = card === undefined ? undefined : defs[card.defId];
    return def?.type === "unit" ? (def.might ?? 0) : 0;
  }
  if (intent.type !== "standardMove" || intent.destination.kind !== "battlefield") return 0;
  const { id } = intent.destination;
  const field = view.battlefields.find((candidate) => candidate.card === id);
  if (field === undefined || field.controller === intent.seat) return 0;
  return intent.unitIds.reduce(
    (sum, unit) =>
      sum + Math.max(0, getMight(view, defs, cardInstanceId(unit), rules.effectProviders)),
    0,
  );
}

/**
 * Com peso de pressão, risco ou defesa, a maior unidade jogável e o maior
 * movimento legal de cada tipo a cada campo também são candidatos: o heurístico
 * pode deixá-los fora dos K melhores.
 */
function withStyle(
  candidates: readonly IntentInput[],
  view: GameState,
  legal: readonly IntentInput[],
  opts: NormalizedOptions,
  rules: EngineRules,
): readonly IntentInput[] {
  const { weights, defs } = opts;
  const readers = [
    ...(weights.pressure === 0
      ? []
      : [(intent: IntentInput) => pressureMight(view, intent, opts, rules)]),
    ...(weights.risk === 0 ? [] : [(intent: IntentInput) => riskMight(view, intent, defs, rules)]),
    ...(weights.guard === 0
      ? []
      : [(intent: IntentInput) => guardMight(view, intent, defs, rules)]),
  ];
  if (readers.length === 0) return candidates;
  const taken = new Set(candidates.map(intentKey));
  const extra: IntentInput[] = [];
  for (const read of readers) {
    const best = new Map<string, { intent: IntentInput; might: number }>();
    for (const intent of legal) {
      const might = read(intent);
      if (might <= 0) continue;
      const slot =
        intent.type === "standardMove" && intent.destination.kind === "battlefield"
          ? intent.destination.id
          : "play";
      const current = best.get(slot);
      if (current === undefined || might > current.might) best.set(slot, { intent, might });
    }
    for (const { intent } of best.values()) {
      const key = intentKey(intent);
      if (taken.has(key)) continue;
      taken.add(key);
      extra.push(intent);
    }
  }
  return [...candidates, ...extra];
}

/**
 * Os ataques que o heurístico pode ter deixado fora dos K melhores (#1499), a
 * cada campo que não controlamos: o movimento legal com mais Might e o grupo da
 * Base, com as maiores primeiro, que basta para superar os defensores. O engine
 * só lista uma unidade ou todas; o grupo do meio vale no `applyIntent`.
 */
export function attackMoves(
  view: GameState,
  seat: Seat,
  legal: readonly IntentInput[],
  defs: CardDefinitionMap,
  rules: EngineRules,
): readonly IntentInput[] {
  const mightOf = (id: CardInstanceId): number =>
    Math.max(0, getMight(view, defs, id, rules.effectProviders));
  const moves: IntentInput[] = [];
  const base = new Set<CardInstanceId>(view.players[seat].base);
  for (const field of view.battlefields) {
    if (field.controller === seat) continue;
    const defenders = field.units.reduce(
      (sum, id) => (view.cards[id]!.controller === seat ? sum : sum + mightOf(id)),
      0,
    );
    let largest: { intent: IntentInput; might: number } | null = null;
    const free: { intent: IntentInput; unit: CardInstanceId; might: number }[] = [];
    for (const intent of legal) {
      if (intent.type !== "standardMove" || intent.destination.kind !== "battlefield") continue;
      if (intent.destination.id !== field.card) continue;
      const units = intent.unitIds.map((id) => cardInstanceId(id));
      const might = units.reduce((sum, id) => sum + mightOf(id), 0);
      if (largest === null || might > largest.might) largest = { intent, might };
      if (units.length === 1 && base.has(units[0]!) && intent.payWith === undefined) {
        free.push({ intent, unit: units[0]!, might });
      }
    }
    if (largest !== null) moves.push(largest.intent);
    free.sort((a, b) => b.might - a.might || (a.unit < b.unit ? -1 : 1));
    const group: CardInstanceId[] = [];
    let might = 0;
    for (const single of free) {
      if (might > defenders) break;
      group.push(single.unit);
      might += single.might;
    }
    const first = free[0]?.intent;
    if (might > defenders && first?.type === "standardMove") {
      moves.push({ ...first, unitIds: [...group].sort() });
    }
  }
  return moves;
}

function withAttacks(
  candidates: readonly IntentInput[],
  view: GameState,
  seat: Seat,
  legal: readonly IntentInput[],
  opts: NormalizedOptions,
  rules: EngineRules,
): readonly IntentInput[] {
  if (!opts.attackCandidates) return candidates;
  const taken = new Set(candidates.map(intentKey));
  const extra: IntentInput[] = [];
  for (const intent of attackMoves(view, seat, legal, opts.defs, rules)) {
    const key = intentKey(intent);
    if (taken.has(key)) continue;
    taken.add(key);
    extra.push(intent);
  }
  return extra.length === 0 ? candidates : [...candidates, ...extra];
}

const isEmpower = (intent: IntentInput): boolean =>
  intent.type === "activateAbility" && intent.abilityId.startsWith("kw:empower:");

/**
 * O `[Empower]` paga agora e só rende no resto do turno: pela nota parcial o
 * feixe o corta antes do fim. A melhor linha que o usou fica, além da largura.
 */
function beamOf(ranked: readonly Node[], opts: NormalizedOptions): Node[] {
  const kept = ranked.slice(0, opts.beamWidth);
  if (!opts.empowerCandidates) return kept;
  const empowered = (node: Node) => node.steps.some((step) => isEmpower(step.action));
  if (kept.some(empowered)) return kept;
  const best = ranked.find(empowered);
  return best === undefined ? kept : [...kept, best];
}

function withEmpower(
  candidates: readonly IntentInput[],
  legal: readonly IntentInput[],
  opts: NormalizedOptions,
): readonly IntentInput[] {
  if (!opts.empowerCandidates) return candidates;
  const taken = new Set(candidates.map(intentKey));
  const extra = legal.filter((intent) => isEmpower(intent) && !taken.has(intentKey(intent)));
  return extra.length === 0 ? candidates : [...candidates, ...extra];
}

/** Melhores K pelo heurístico, mais os intents que fecham turno/chain/showdown. */
function rankedCandidates(
  baseInput: BotInput,
  legal: readonly IntentInput[],
  opts: NormalizedOptions,
): readonly IntentInput[] {
  const actionable = legal.filter((intent) => intent.type !== "concede");
  const withoutRunes = actionable.filter((intent) => intent.type !== "activateRune");
  const pool = withoutRunes.length > 0 ? withoutRunes : actionable;
  if (pool.length <= 1) return pool;
  const ranked: IntentInput[] = [];
  const taken = new Set<string>();
  let remaining = [...pool];
  let rng = baseInput.rng;
  while (ranked.length < opts.candidates && remaining.length > 0) {
    let chosen: IntentInput | null = null;
    try {
      const pick = opts.base.choose({ ...baseInput, legal: remaining, rng });
      const key = intentKey(pick);
      chosen = remaining.find((intent) => intentKey(intent) === key) ?? null;
    } catch {
      chosen = null;
    }
    if (chosen === null) chosen = remaining[0]!;
    const key = intentKey(chosen);
    ranked.push(chosen);
    taken.add(key);
    remaining = remaining.filter((intent) => intentKey(intent) !== key);
    rng = nextUint32(rng).rng;
  }
  for (const intent of pool) {
    if (
      intent.type !== "endTurn" &&
      intent.type !== "passFocus" &&
      intent.type !== "passPriority"
    ) {
      continue;
    }
    const key = intentKey(intent);
    if (!taken.has(key)) {
      ranked.push(intent);
      taken.add(key);
    }
  }
  return ranked;
}

/** Valor de Might de unidades nossas que sobrevivem à melhor resposta visível. */
function survivingValue(
  state: GameState,
  seat: Seat,
  defs: CardDefinitionMap,
  rules: EngineRules,
): number {
  const foe = opponentOf(seat);
  const isUnit = (id: CardInstanceId, controller: Seat): boolean => {
    const card = state.cards[id];
    if (!card || card.controller !== controller) return false;
    const def = defs[card.defId];
    return def?.type === "unit" || card.token === true;
  };
  const mightOf = (id: CardInstanceId): number =>
    Math.max(0, getMight(state, defs, id, rules.effectProviders));
  const lethalOf = (id: CardInstanceId): number => {
    const card = state.cards[id]!;
    return Math.max(1, mightOf(id) - card.damage);
  };
  const side = (owner: Seat) => {
    const base = state.players[owner].base.filter((id) => isUnit(id, owner));
    const fields = state.battlefields.map((bf) => ({
      field: bf,
      units: bf.units.filter((id) => isUnit(id, owner)),
    }));
    // Unidades exaustas ainda lutam no campo; só não se movem. Stunned não
    // causa dano de combate. Unidades na Base só ameaçam depois de se moverem,
    // então a melhor resposta visível é o que já está no mesmo campo (o turno
    // simulado do oponente mede o resto).
    const hits = (id: CardInstanceId): number => (state.cards[id]!.stunned ? 0 : mightOf(id));
    return {
      base,
      fields,
      powerAt: new Map(
        fields.map(
          ({ field, units }) => [field.card, units.reduce((sum, id) => sum + hits(id), 0)] as const,
        ),
      ),
    };
  };
  const ours = side(seat);
  const theirs = side(foe);
  const threatOn = (_owner: typeof ours, enemy: typeof theirs, fieldId: CardInstanceId): number =>
    enemy.powerAt.get(fieldId) ?? 0;
  const survivors = (owner: typeof ours, enemy: typeof theirs): number => {
    let total = owner.base.reduce((sum, id) => sum + mightOf(id), 0);
    for (const { field, units } of owner.fields) {
      let threat = threatOn(owner, enemy, field.card);
      const sorted = [...units]
        .map((id) => ({ id, lethal: lethalOf(id), might: mightOf(id) }))
        .sort((a, b) => a.lethal - b.lethal);
      for (const unit of sorted) {
        if (threat >= unit.lethal) {
          threat -= unit.lethal;
          continue;
        }
        total += unit.might;
      }
    }
    return total;
  };
  return survivors(ours, theirs) - survivors(theirs, ours);
}

/** Converte o logit do modelo para a escala dos pesos (um ponto ≈ 5). */
const VALUE_SCALE = 10;

/** Nota de posição para `seat` (sem a penalidade de energia não usada). */
function evaluatePosition(
  state: GameState,
  seat: Seat,
  opts: NormalizedOptions,
  rules: EngineRules,
): number {
  const { weights, defs, value } = opts;
  if (state.status.kind === "finished") {
    return state.status.winner === seat ? weights.win : -weights.win;
  }
  const foe = opponentOf(seat);
  const points = state.players[seat].points - state.players[foe].points;
  const ours = state.battlefields.filter((field) => field.controller === seat).length;
  const theirs = state.battlefields.filter((field) => field.controller === foe).length;
  const hand = state.players[seat].hand.length;
  const learned =
    value === null
      ? 0
      : opts.valueWeight * VALUE_SCALE * valueLogit(valueFeatures(state, seat, defs, rules), value);
  return (
    weights.point * points +
    weights.hold * (ours - theirs) +
    weights.unit * survivingValue(state, seat, defs, rules) +
    weights.hand * hand +
    learned
  );
}

function unusedResources(state: GameState, seat: Seat): number {
  const pool = state.runePools[seat];
  if (!pool) return 0;
  const power = Object.values(pool.power ?? {}).reduce((sum, value) => sum + (value ?? 0), 0);
  return (pool.energy ?? 0) + (pool.universal ?? 0) + power;
}

/** O que ficou parado no fim do turno: recursos no pool e Equipment pagável na mão. */
function wastedTurn(state: GameState, seat: Seat, opts: NormalizedOptions): number {
  const resources = opts.weights.unusedEnergy * unusedResources(state, seat);
  if (opts.idleGear === 0) return resources;
  return resources + opts.idleGear * payableGear(state, seat, opts.defs);
}

/** Equipment na mão que as runas prontas e o pool ainda pagam. */
function payableGear(state: GameState, seat: Seat, defs: CardDefinitionMap): number {
  return state.players[seat].hand.filter((id) => {
    const def = defs[state.cards[id]!.defId];
    if (def?.keywords?.some((keyword) => keyword.id === "equip") !== true) return false;
    const cost = { energy: def.energyCost, power: def.powerCost };
    return canonicalPayment(state, seat, cost, defs, def.domains) !== null;
  }).length;
}

const ID_TOKEN = /(?<![A-Za-z0-9])(?:c|ch|tr|dl|dc|pv)\d+(?!\d)/g;
const ID_TOKEN_TEST = /(?<![A-Za-z0-9])(?:c|ch|tr|dl|dc|pv)\d+(?!\d)/;
const ID_SHAPE = /^(?:c|ch|tr|dl|dc|pv)\d+$/;

/** Caminho estável (sem id de instância) de cada carta visível na projeção. */
function cardPaths(view: GameState): Map<string, string> {
  const paths = new Map<string, string>();
  const visible = (id: CardInstanceId): boolean => {
    const card = view.cards[id];
    return card !== undefined && card.defId !== "__hidden__" && !id.startsWith("?");
  };
  const addArray = (ids: readonly CardInstanceId[] | undefined, prefix: string) => {
    if (!ids) return;
    ids.forEach((id, index) => {
      if (visible(id)) paths.set(id, `${prefix}[${index}]`);
    });
  };
  for (const seat of SEATS) {
    const player = view.players[seat];
    const zones = [
      "legendZone",
      "sideLegends",
      "collection",
      "championZone",
      "hand",
      "mainDeck",
      "base",
      "runeDeck",
      "trash",
      "banishment",
    ] as const;
    for (const zone of zones) {
      const ids = player[zone] as readonly CardInstanceId[] | undefined;
      addArray(ids, `${seat}.${zone}`);
    }
  }
  view.battlefields.forEach((bf, index) => {
    if (visible(bf.card)) paths.set(bf.card, `bf[${index}].card`);
    addArray(bf.units, `bf[${index}].units`);
    addArray(bf.gear, `bf[${index}].gear`);
    if (bf.facedown !== null && visible(bf.facedown)) {
      paths.set(bf.facedown, `bf[${index}].facedown`);
    }
    addArray(bf.facedownExtra, `bf[${index}].facedownExtra`);
    if (bf.replacedCard !== undefined && visible(bf.replacedCard)) {
      paths.set(bf.replacedCard, `bf[${index}].replacedCard`);
    }
  });
  // Cartas visíveis fora das zonas (chain, efeitos): caminho por assinatura pública.
  const rest = Object.values(view.cards)
    .filter((card) => card.defId !== "__hidden__" && !paths.has(card.id))
    .map((card) => ({
      id: card.id,
      sig: [card.defId, card.owner, card.controller, card.exhausted ? 1 : 0, card.damage ?? 0].join(
        ":",
      ),
    }))
    .sort((a, b) => a.sig.localeCompare(b.sig));
  const counts = new Map<string, number>();
  for (const { id, sig } of rest) {
    const index = counts.get(sig) ?? 0;
    counts.set(sig, index + 1);
    paths.set(id, `extra:${sig}#${index}`);
  }
  return paths;
}

function normalizeString(value: string, paths: ReadonlyMap<string, string>): string {
  const mapped = paths.get(value);
  if (mapped !== undefined) return mapped;
  if (ID_SHAPE.test(value)) return "#";
  return ID_TOKEN_TEST.test(value) ? value.replace(ID_TOKEN, "#") : value;
}

function semanticize(value: unknown, paths: ReadonlyMap<string, string>): unknown {
  if (typeof value === "string") return normalizeString(value, paths);
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => semanticize(item, paths));
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    out[normalizeString(key, paths)] = semanticize(child, paths);
  }
  return out;
}

/** Impressão da projeção sem os ids de instância (o que reaproveitar compara). */
function semanticKey(view: GameState): string {
  return hashValue(semanticize(view, cardPaths(view)));
}

function mapStringIds(value: unknown, idMap: ReadonlyMap<string, string>): unknown {
  if (typeof value === "string") return idMap.get(value) ?? value;
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => mapStringIds(item, idMap));
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    const mappedKey = idMap.get(key) ?? key;
    out[mappedKey] = mapStringIds(child, idMap);
  }
  return out;
}

/** Traduz a ação do mundo sorteado para os ids reais do estado atual. */
function translateAction(
  action: IntentInput,
  expectedView: GameState,
  actualView: GameState,
): IntentInput {
  const expectedPaths = cardPaths(expectedView);
  const actualByPath = new Map<string, string>();
  for (const [id, path] of cardPaths(actualView)) actualByPath.set(path, id);
  const idMap = new Map<string, string>();
  for (const [id, path] of expectedPaths) {
    const actualId = actualByPath.get(path);
    if (actualId !== undefined) idMap.set(id, actualId);
  }
  const expectedDecision = expectedView.pendingDecision;
  const actualDecision = actualView.pendingDecision;
  if (
    expectedDecision !== null &&
    actualDecision !== null &&
    expectedDecision.kind === actualDecision.kind &&
    expectedDecision.options.length === actualDecision.options.length
  ) {
    expectedDecision.options.forEach((option, index) => {
      const actualOption = actualDecision.options[index];
      if (
        typeof option === "string" &&
        typeof actualOption === "string" &&
        ID_SHAPE.test(option) &&
        !idMap.has(option)
      ) {
        idMap.set(option, actualOption);
      }
    });
  }
  const mapped = mapStringIds(action, idMap) as IntentInput;
  if (
    mapped.type === "decide" &&
    actualDecision !== null &&
    actualDecision.kind === expectedDecision?.kind
  ) {
    return { ...mapped, decisionId: actualDecision.id };
  }
  return mapped;
}

interface PlanStep {
  readonly action: IntentInput;
  /** Pressão desta ação (só nossas; ver `pressureMight`). */
  readonly pressure?: number;
  /** Might levada para uma luta (só nossas; ver `riskMight`). */
  readonly risk?: number;
  /** Projeção prevista antes desta ação (para reaproveitar o plano). */
  readonly expectedView: GameState;
}

interface Plan {
  readonly steps: readonly PlanStep[];
  readonly ownEndState: GameState | null;
  readonly postEndState: GameState;
  readonly ownScore: number;
  readonly baselineEval: number;
  finalScore: number;
  readonly respondable: boolean;
  readonly rng: RngState;
  readonly order: number;
}

interface Node {
  readonly state: GameState;
  readonly steps: readonly PlanStep[];
  readonly rng: RngState;
  readonly order: number;
}

interface PendingPlan {
  readonly seat: Seat;
  readonly steps: readonly PlanStep[];
}

/** Parcela das jogadas do plano na nota: pressão e risco (0 com os pesos em 0). */
function driveValue(steps: readonly PlanStep[], weights: TurnPlannerWeights): number {
  if (weights.pressure === 0 && weights.risk === 0) return 0;
  return steps.reduce(
    (sum, step) => sum + weights.pressure * (step.pressure ?? 0) + weights.risk * (step.risk ?? 0),
    0,
  );
}

/** Compara opções fora do turno próprio/chain/decisions com a mesma nota. */
function* compareOptions(
  input: BotInput,
  opts: NormalizedOptions,
  rules: EngineRules,
  budget: Budget,
  cursor: { rng: RngState },
): Generator<TurnPlannerPause, TurnPlannerDecision, void> {
  const legal = input.legal.filter((intent) => intent.type !== "concede");
  const candidates = rankedCandidates(input, legal, opts);
  const detDraw = nextUint32(cursor.rng);
  cursor.rng = detDraw.rng;
  let world: GameState;
  try {
    world = determinize(input.view, input.seat, opts.defs, opts.pool, seedRng(detDraw.value));
  } catch (error) {
    if (error instanceof DeterminizeError || error instanceof InternalEngineError) {
      return heuristicChoice(input, opts, budget, failureOf(error));
    }
    throw error;
  }
  const fallback = input.legal.find(
    (intent) => intent.type !== "concede" && intent.seat === input.seat,
  );
  if (fallback === undefined) return heuristicChoice(input, opts, budget, NO_PLAN);
  let best: { intent: IntentInput; score: number; order: number } | null = null;
  let order = 0;
  for (const candidate of candidates) {
    const applied = yield* applySim(world, candidate, opts.defs, rules, budget);
    if (!applied.ok) {
      if (applied.reason === "budget") return heuristicChoice(input, opts, budget, NO_BUDGET);
      order += 1;
      continue;
    }
    const resolved = yield* resolveToStable(applied.state, opts, rules, budget, {
      rng: cursor.rng,
    });
    if (resolved.status === "budget") return heuristicChoice(input, opts, budget, NO_BUDGET);
    if (resolved.status === "dead") {
      order += 1;
      continue;
    }
    const score = evaluatePosition(resolved.state, input.seat, opts, rules);
    if (best === null || score > best.score) best = { intent: candidate, score, order };
    order += 1;
  }
  if (best === null) return heuristicChoice(input, opts, budget, NO_PLAN);
  return {
    intent: best.intent,
    source: "plan",
    simulatedPlays: budget.used,
    plannedActions: [best.intent],
    score: best.score,
    timeLimitHit: budget.timedOut,
    budgetExhausted: spent(budget),
  };
}

const NO_PLAN: TurnPlannerFallback = { reason: "no_plan" };
const NO_BUDGET: TurnPlannerFallback = { reason: "budget" };

function failureOf(error: DeterminizeError | InternalEngineError): TurnPlannerFallback {
  return {
    reason: error instanceof DeterminizeError ? "determinize" : "engine",
    detail: error.message,
  };
}

function heuristicChoice(
  input: BotInput,
  opts: NormalizedOptions,
  budget: Budget,
  fallback?: TurnPlannerFallback,
): TurnPlannerDecision {
  return {
    intent: opts.base.choose(input),
    source: "heuristic",
    simulatedPlays: budget.used,
    plannedActions: [],
    score: null,
    timeLimitHit: budget.timedOut,
    budgetExhausted: spent(budget),
    ...(fallback === undefined ? {} : { fallback }),
  };
}

export function createTurnPlanner(options: TurnPlannerOptions): TurnPlanner {
  const opts = normalize(options);
  let pending: PendingPlan | null = null;
  let last: TurnPlannerDecision | null = null;

  function reuse(input: BotInput): TurnPlannerDecision | null {
    if (pending === null || pending.seat !== input.seat || pending.steps.length === 0) return null;
    const step = pending.steps[0]!;
    if (semanticKey(step.expectedView) !== semanticKey(input.view)) {
      pending = null;
      return null;
    }
    const translated = translateAction(step.action, step.expectedView, input.view);
    const key = intentKey(translated);
    const legal = input.legal.find((intent) => intentKey(intent) === key);
    if (legal === undefined) {
      pending = null;
      return null;
    }
    pending =
      pending.steps.length > 1 ? { seat: pending.seat, steps: pending.steps.slice(1) } : null;
    return {
      intent: legal,
      source: "reuse",
      simulatedPlays: 0,
      plannedActions: [legal],
      score: last?.score ?? null,
      budgetExhausted: false,
      timeLimitHit: false,
    };
  }

  function* searchImpl(
    input: BotInput,
    reuseResult: TurnPlannerDecision | null,
  ): Generator<TurnPlannerPause, TurnPlannerDecision, void> {
    if (reuseResult !== null) return reuseResult;
    const legalOptions = input.legal.filter((intent) => intent.type !== "concede");
    if (legalOptions.length === 0) {
      const only = input.legal[0];
      if (only === undefined) throw new Error("turnPlanner: no legal intent to choose from");
      return {
        intent: only,
        source: "heuristic",
        simulatedPlays: 0,
        plannedActions: [],
        score: null,
        budgetExhausted: false,
        timeLimitHit: false,
      };
    }
    if (legalOptions.length === 1) {
      return {
        intent: legalOptions[0]!,
        source: "heuristic",
        simulatedPlays: 0,
        plannedActions: [legalOptions[0]!],
        score: null,
        budgetExhausted: false,
        timeLimitHit: false,
      };
    }
    const totalLimit = opts.budget;
    const beamLimit = Math.max(1, Math.floor(totalLimit * 0.6));
    const clock = opts.timeLimitMs === null ? null : opts.now;
    const startedAt = clock === null ? 0 : clock();
    const timeAfter = (share: number) =>
      clock === null ? Number.POSITIVE_INFINITY : startedAt + opts.timeLimitMs! * share;
    const budget: Budget = {
      used: 0,
      limit: beamLimit,
      deadline: timeAfter(0.6),
      now: clock,
      timedOut: false,
    };
    const setup = input.legal.some(
      (intent) =>
        intent.type === "mulligan" ||
        intent.type === "chooseBattlefield" ||
        intent.type === "chooseTurnOrder" ||
        intent.type === "startGame",
    );
    if (setup) {
      pending = null;
      return heuristicChoice(input, opts, budget);
    }
    if (input.view.pendingDecision !== null) {
      // A projeção esvazia o `resume` da decisão pendente: não dá para
      // determinizar e stepar o `decide` a partir daqui. Fica a heurística.
      pending = null;
      return heuristicChoice(input, opts, budget);
    }

    const view = input.view;
    const rules = input.rules;
    const seat = input.seat;
    const ownTurnOpen =
      view.status.kind === "playing" &&
      view.turn.turnPlayer === seat &&
      view.turn.phase === "main" &&
      view.chain.items.length === 0 &&
      view.resolving !== true &&
      view.showdown === null &&
      view.pendingDecision === null &&
      input.legal.some((intent) => intent.type === "endTurn");
    const firstDraw = nextUint32(input.rng);
    const cursor = { rng: firstDraw.rng };
    if (!ownTurnOpen) {
      pending = null;
      return yield* compareOptions(input, opts, rules, budget, cursor);
    }

    let world: GameState;
    try {
      world = determinize(view, seat, opts.defs, opts.pool, seedRng(firstDraw.value));
    } catch (error) {
      if (error instanceof DeterminizeError || error instanceof InternalEngineError) {
        pending = null;
        return heuristicChoice(input, opts, budget, failureOf(error));
      }
      throw error;
    }

    const root: Node = {
      state: world,
      steps: [],
      rng: cursor.rng,
      order: 0,
    };
    let orderCounter = 1;
    const seen = new Set<string>([hashState(world)]);
    const seenTerminals = new Set<string>();
    const terminals: Plan[] = [];
    let active: Node[] = [root];
    let exhausted = false;
    let baselinePlan: Plan | null = null;

    const pushTerminal = (plan: Plan) => {
      const key = hashState(plan.postEndState);
      if (seenTerminals.has(key)) return;
      seenTerminals.add(key);
      terminals.push(plan);
    };

    // Linha gulosa completa do heurístico (garante um plano que nunca termina o
    // turno antes do que o heurístico jogaria; a busca em feixe procura melhor).
    {
      const steps: PlanStep[] = [];
      const rolloutCursor = { rng: root.rng };
      let current = world;
      let done = false;
      for (let count = 0; count < MAX_RESPONSE_STEPS && !done; count++) {
        if (spent(budget)) break;
        if (current.status.kind === "finished") {
          const score = evaluatePosition(current, seat, opts, rules);
          const plan: Plan = {
            steps,
            ownEndState: null,
            postEndState: current,
            ownScore: score,
            baselineEval: score,
            finalScore: score,
            respondable: false,
            rng: rolloutCursor.rng,
            order: 0,
          };
          baselinePlan = plan;
          pushTerminal(plan);
          break;
        }
        const acting = yield* actingTurn(current, opts, rules, budget);
        if (acting === null) break;
        const picked = heuristicIntent(current, acting, opts, rules, rolloutCursor);
        if (picked === null) break;
        let intent = picked.intent;
        if (steps.length === 0 && acting.seat === seat) {
          const key = intentKey(intent);
          const actual = input.legal.find((candidate) => intentKey(candidate) === key);
          if (actual === undefined) break;
          intent = actual;
        }
        const isOwn = acting.seat === seat;
        const preState = current;
        const step: PlanStep | null = isOwn
          ? {
              action: intent,
              pressure: pressureMight(preState, intent, opts, rules),
              risk: opts.weights.risk === 0 ? 0 : riskMight(preState, intent, opts.defs, rules),
              expectedView: steps.length === 0 ? view : picked.view,
            }
          : null;
        const applied = yield* applySim(current, intent, opts.defs, rules, budget);
        if (!applied.ok) break;
        if (step !== null) steps.push(step);
        if (applied.state.status.kind === "finished") {
          const score = evaluatePosition(applied.state, seat, opts, rules);
          const plan: Plan = {
            steps,
            ownEndState: null,
            postEndState: applied.state,
            ownScore: score,
            baselineEval: score,
            finalScore: score,
            respondable: false,
            rng: rolloutCursor.rng,
            order: 0,
          };
          baselinePlan = plan;
          pushTerminal(plan);
          done = true;
          break;
        }
        if (intent.type === "endTurn") {
          const baseline = evaluatePosition(preState, seat, opts, rules);
          const wasted = wastedTurn(preState, seat, opts);
          const ownScore =
            baseline -
            wasted +
            driveValue(steps, opts.weights) +
            styleValue(preState, seat, opts.defs, rules, opts.weights);
          const plan: Plan = {
            steps,
            ownEndState: preState,
            postEndState: applied.state,
            ownScore,
            baselineEval: baseline,
            finalScore: ownScore,
            respondable: true,
            rng: rolloutCursor.rng,
            order: 0,
          };
          baselinePlan = plan;
          pushTerminal(plan);
          done = true;
          break;
        }
        current = applied.state;
      }
    }

    for (let depth = 0; depth < opts.maxOwnPlays && active.length > 0; depth++) {
      if (spent(budget)) {
        exhausted = true;
        break;
      }
      const nextNodes: Node[] = [];
      for (const node of active) {
        if (spent(budget)) {
          exhausted = true;
          break;
        }
        const isRoot = node === root;
        const nodeView = isRoot ? view : projectState(node.state, seat);
        const legalAtNode = isRoot
          ? input.legal
          : yield* simLegal(node.state, seat, opts, rules, budget);
        const baseInput: BotInput = isRoot
          ? input
          : botInput(node.state, seat, opts.defs, {
              rng: node.rng,
              rules,
              legal: legalAtNode,
            });
        const ranked = withAttacks(
          withStyle(
            rankedCandidates(baseInput, legalAtNode, opts),
            node.state,
            legalAtNode,
            opts,
            rules,
          ),
          node.state,
          seat,
          legalAtNode,
          opts,
          rules,
        );
        const candidates = withEmpower(ranked, legalAtNode, opts);
        for (const candidate of candidates) {
          if (spent(budget)) {
            exhausted = true;
            break;
          }
          const applied = yield* applySim(node.state, candidate, opts.defs, rules, budget);
          if (!applied.ok) {
            if (applied.reason === "budget") {
              exhausted = true;
              break;
            }
            continue;
          }
          const step: PlanStep = {
            action: candidate,
            expectedView: nodeView,
            pressure: pressureMight(node.state, candidate, opts, rules),
            risk: opts.weights.risk === 0 ? 0 : riskMight(node.state, candidate, opts.defs, rules),
          };
          const steps = [...node.steps, step];
          const childRng = node.rng;
          if (applied.state.status.kind === "finished") {
            const score = evaluatePosition(applied.state, seat, opts, rules);
            pushTerminal({
              steps,
              ownEndState: null,
              postEndState: applied.state,
              ownScore: score,
              baselineEval: score,
              finalScore: score,
              respondable: false,
              rng: childRng,
              order: orderCounter++,
            });
            continue;
          }
          if (candidate.type === "endTurn") {
            const ownEnd = node.state;
            const postEnd = applied.state;
            const baseline = evaluatePosition(ownEnd, seat, opts, rules);
            const wasted = wastedTurn(ownEnd, seat, opts);
            const ownScore =
              baseline -
              wasted +
              driveValue(steps, opts.weights) +
              styleValue(ownEnd, seat, opts.defs, rules, opts.weights);
            const finished = postEnd.status.kind === "finished";
            const finalScore = finished ? evaluatePosition(postEnd, seat, opts, rules) : ownScore;
            pushTerminal({
              steps,
              ownEndState: ownEnd,
              postEndState: postEnd,
              ownScore,
              baselineEval: baseline,
              finalScore,
              respondable: !finished,
              rng: childRng,
              order: orderCounter++,
            });
            continue;
          }
          const childCursor = { rng: childRng };
          const autoSteps: PlanStep[] = [];
          const advanced = yield* advanceToOurMain(
            applied.state,
            seat,
            opts,
            rules,
            budget,
            childCursor,
            autoSteps,
          );
          if (advanced.status === "budget") {
            exhausted = true;
            break;
          }
          if (advanced.status === "dead") continue;
          const fullSteps = [...steps, ...autoSteps];
          if (advanced.status === "finished") {
            const score = evaluatePosition(advanced.state, seat, opts, rules);
            pushTerminal({
              steps: fullSteps,
              ownEndState: null,
              postEndState: advanced.state,
              ownScore: score,
              baselineEval: score,
              finalScore: score,
              respondable: false,
              rng: childCursor.rng,
              order: orderCounter++,
            });
            continue;
          }
          const stateKey = hashState(advanced.state);
          if (seen.has(stateKey)) continue;
          seen.add(stateKey);
          nextNodes.push({
            state: advanced.state,
            steps: fullSteps,
            rng: childCursor.rng,
            order: orderCounter++,
          });
        }
        if (exhausted) break;
      }
      if (nextNodes.length === 0) {
        active = [];
        continue;
      }
      const rank = (node: Node): number =>
        evaluatePosition(node.state, seat, opts, rules) +
        driveValue(node.steps, opts.weights) +
        styleValue(node.state, seat, opts.defs, rules, opts.weights);
      nextNodes.sort((a, b) => rank(b) - rank(a) || a.order - b.order);
      active = beamOf(nextNodes, opts);
    }

    if (terminals.length === 0) {
      pending = null;
      return heuristicChoice(input, opts, budget, spent(budget) ? NO_BUDGET : NO_PLAN);
    }

    terminals.sort((a, b) => b.ownScore - a.ownScore || a.order - b.order);
    const responseCount = Math.max(0, Math.min(opts.responsePlans, terminals.length));
    const top = terminals.slice(0, responseCount);
    if (opts.responsePlans > 0 && baselinePlan !== null && !top.includes(baselinePlan)) {
      top.push(baselinePlan);
    }
    if (top.length === 0) top.push(terminals[0]!);
    budget.limit = totalLimit;
    budget.deadline = timeAfter(1);
    interface Track {
      readonly plan: Plan;
      state: GameState;
      readonly cursor: { rng: RngState };
      steps: number;
      readonly totalSteps: number;
      done: boolean;
    }
    const tracks: Track[] = top
      .filter((plan) => plan.respondable && opts.responsePlans > 0)
      .map((plan) => ({
        plan,
        state: plan.postEndState,
        cursor: { rng: plan.rng },
        steps: 0,
        totalSteps: MAX_RESPONSE_STEPS,
        done: false,
      }));
    // Os planos avançam juntos: se o orçamento acabar, todos têm a mesma
    // quantidade de jogadas do oponente simulada (nenhum fica sem resposta).
    let anyProgress = true;
    while (anyProgress && !spent(budget)) {
      anyProgress = false;
      for (const track of tracks) {
        if (track.done) continue;
        if (spent(budget)) break;
        const current = track.state;
        if (current.status.kind === "finished") {
          track.done = true;
          continue;
        }
        if (
          current.turn.turnPlayer === seat &&
          current.turn.phase === "main" &&
          current.chain.items.length === 0 &&
          !current.resolving &&
          current.showdown === null &&
          current.pendingDecision === null
        ) {
          track.done = true;
          continue;
        }
        if (track.steps >= track.totalSteps) {
          track.done = true;
          continue;
        }
        const acting = yield* actingTurn(current, opts, rules, budget);
        if (acting === null) {
          track.done = true;
          continue;
        }
        const picked = heuristicIntent(current, acting, opts, rules, track.cursor);
        if (picked === null) {
          track.done = true;
          continue;
        }
        const applied = yield* applySim(current, picked.intent, opts.defs, rules, budget);
        if (!applied.ok) {
          if (applied.reason === "budget") break;
          track.done = true;
          continue;
        }
        track.state = applied.state;
        track.steps += 1;
        anyProgress = true;
      }
    }
    for (const track of tracks) {
      const endEval = evaluatePosition(track.state, seat, opts, rules);
      track.plan.finalScore =
        track.plan.ownScore + opts.weights.response * (endEval - track.plan.baselineEval);
    }

    let chosen = top[0]!;
    for (const plan of top) {
      const better =
        plan.finalScore > chosen.finalScore ||
        (plan.finalScore === chosen.finalScore &&
          (plan.ownScore > chosen.ownScore ||
            (plan.ownScore === chosen.ownScore &&
              (plan.steps.length > chosen.steps.length ||
                (plan.steps.length === chosen.steps.length && plan.order < chosen.order)))));
      if (better) chosen = plan;
    }

    if (baselinePlan !== null && chosen !== baselinePlan) {
      const baselineFirst = baselinePlan.steps[0]?.action;
      const chosenFirst = chosen.steps[0]?.action;
      const differentFirst =
        baselineFirst !== undefined &&
        chosenFirst !== undefined &&
        intentKey(baselineFirst) !== intentKey(chosenFirst);
      if (differentFirst && chosen.finalScore <= baselinePlan.finalScore + opts.switchMargin) {
        chosen = baselinePlan;
      }
    }
    const first = chosen.steps[0];
    if (first === undefined) {
      pending = null;
      return heuristicChoice(input, opts, budget, NO_PLAN);
    }
    pending = chosen.steps.length > 1 ? { seat, steps: chosen.steps.slice(1) } : null;
    return {
      intent: first.action,
      source: "plan",
      simulatedPlays: budget.used,
      plannedActions: chosen.steps.map((step) => step.action),
      score: chosen.finalScore,
      timeLimitHit: budget.timedOut,
      budgetExhausted: exhausted || spent(budget),
    };
  }

  const planner: TurnPlanner = {
    name: opts.name,
    *search(input) {
      const reused = reuse(input);
      const decision = yield* searchImpl(input, reused);
      last = decision;
      return decision;
    },
    choose(input) {
      const generator = planner.search(input);
      let next = generator.next();
      while (!next.done) next = generator.next();
      return next.value.intent;
    },
    lastDecision() {
      return last;
    },
  };
  return planner;
}
