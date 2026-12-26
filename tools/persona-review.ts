/**
 * Revisa as jogadas de um assento numa partida gravada (#1531): aponta as
 * suspeitas, para virarem posições do banco (#1499). Local, sem banco nem rede.
 *
 * Em cada decisão do assento:
 *
 * 1. o planejador contra pessoas (`PLANNER_STRENGTH`) é perguntado só com a
 *    projeção do assento, no orçamento de produção e com 10x, sem teto de tempo;
 * 2. se a jogada feita difere da busca longa, as duas são jogadas até o fim em
 *    continuações pareadas (heurística nos dois lados; o que o assento não vê é
 *    re-sorteado das listas do replay) e sai a diferença de vitórias com IC95%;
 * 3. sem busca, marca turno encerrado com carta ou habilidade pagável, ataque
 *    que vencia a partida e não foi feito, e Reaction guardada antes de perder
 *    um campo.
 *
 * Cada decisão tem uma seed própria (seed da revisão + `seq`): a saída não
 * depende do número de processos. Cada decisão é buscada do zero, sem o plano
 * guardado do turno. A saída não tem nome de jogador.
 *
 * Uso (um replay por jogo; numa Bo3, um comando por jogo):
 *   pnpm personas:review -- --replay=<arquivo.json> --seat=p2
 *   pnpm personas:review -- --replay=<arquivo.json> --seat=p2 --json
 *
 * Opções: `--games=40` continuações, `--seed=1`, `--jobs=2` processos,
 * `--budget` (produção; a busca longa é 10x, ou `--long-budget`),
 * `--persona=<id>` (estilo; padrão: a primeira do catálogo com aquele deck).
 */

import { fork } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { botInput, botRng, heuristicBot } from "@/lib/sim/ai";
import { attackMoves } from "@/lib/sim/ai/turn-planner";
import { tournamentDeckConfig, TOURNAMENT_DECKS } from "@/lib/sim/cards";
import {
  applyIntent,
  candidateIntents,
  createGame,
  DEFAULT_RULES,
  hashState,
  isIllegalIntentError,
  legalIntents,
  nextInt,
  opponentOf,
  seedRng,
  SEATS,
  shuffle,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameState,
  type IntentInput,
  type RngState,
  type Seat,
} from "@/lib/sim/engine";
import { isAddAbility } from "@/lib/sim/engine/dsl/activated";
import { matchReplaySchema, replayDefinitions, type MatchReplay } from "@/lib/sim/replay";
import { PERSONAS, stableHash32, type Persona } from "@/server/online/personas";
import {
  catalogProfile,
  createPlannerBrain,
  drainSearch,
  PERSONA_PEOPLE_BUDGET,
} from "@/server/online/personas/planner-player";

const TRUSTED = { trusted: true } as const;
const MAX_PLAYOUT_STEPS = 2_000;
const Z_95 = 1.959964;

export interface ReviewOptions {
  readonly seat: Seat;
  readonly games: number;
  readonly seed: number;
  readonly budget: number;
  readonly longBudget: number;
  readonly personaId?: string;
}

export const DEFAULT_REVIEW_OPTIONS = Object.freeze({
  games: 40,
  seed: 1,
  budget: PERSONA_PEOPLE_BUDGET,
  longBudget: PERSONA_PEOPLE_BUDGET * 10,
});

export interface ReviewItem {
  readonly turn: number;
  readonly seq: number;
  readonly played: string;
  /** A jogada da busca longa ou, sem diferença, a que a marca aponta. */
  readonly better: string | null;
  /** Vitórias da melhor menos as da feita, em pontos percentuais. */
  readonly diff: number | null;
  readonly ci95: readonly [number, number] | null;
  readonly reasons: readonly string[];
}

export interface ReviewReport {
  readonly seat: Seat;
  readonly seed: number;
  readonly games: number;
  readonly budget: number;
  readonly longBudget: number;
  /** Decisões do assento com mais de uma opção. */
  readonly decisions: number;
  /** Quantas diferem da busca longa. */
  readonly differing: number;
  /** Aviso quando o replay só pôde ser refeito em parte. */
  readonly warning: string | null;
  readonly items: readonly ReviewItem[];
}

interface Decision {
  readonly state: GameState;
  readonly legal: readonly IntentInput[];
  readonly made: IntentInput;
  /** Marcas que dependem do que veio depois da jogada. */
  readonly later: string[];
}

export interface ReviewGame {
  readonly defs: CardDefinitionMap;
  readonly persona: Persona;
  readonly replay: MatchReplay;
  readonly options: ReviewOptions;
  readonly decisions: readonly Decision[];
  readonly warning: string | null;
}

function personaFor(replay: MatchReplay, options: ReviewOptions): Persona {
  if (options.personaId !== undefined) {
    const chosen = PERSONAS.find((persona) => persona.id === options.personaId);
    if (chosen === undefined) throw new Error("Unknown persona id in --persona");
    return chosen;
  }
  const legend = replay.config.players[options.seat].legend;
  const deck = TOURNAMENT_DECKS.find((entry) => tournamentDeckConfig(entry).legend === legend);
  return PERSONAS.find((persona) => persona.tournamentDeckId === deck?.id) ?? PERSONAS[0]!;
}

function legalFor(state: GameState, seat: Seat, defs: CardDefinitionMap): IntentInput[] {
  return legalIntents(state, seat, defs, DEFAULT_RULES, TRUSTED);
}

function apply(state: GameState, intent: IntentInput, defs: CardDefinitionMap): GameState {
  return applyIntent(state, intent, defs, DEFAULT_RULES, TRUSTED).state;
}

/** A cada `endTurn`, `passFocus`… o resto do engine vê a jogada sem o `expectedSeq`. */
function bare(intent: IntentInput): IntentInput {
  const copy = { ...intent };
  delete copy.expectedSeq;
  return copy;
}

const RESPONSE_PLAYS = new Set(["playCard", "activateAbility"]);

/** Refaz a partida e separa as decisões do assento. */
export function loadReview(replay: MatchReplay, options: ReviewOptions): ReviewGame {
  const { seat } = options;
  const defs = replayDefinitions(replay.config);
  const checkpoints = new Map(replay.checkpoints.map((point) => [point.step, point.hash]));
  const decisions: Decision[] = [];
  let warning: string | null = null;
  let state = createGame(replay.config, defs, DEFAULT_RULES);
  // Reactions guardadas num Showdown de um campo nosso, até o Showdown fechar.
  let held: { readonly field: CardInstanceId; readonly decision: Decision } | null = null;

  for (const [step, recorded] of replay.intents.entries()) {
    const made = bare(recorded);
    let decision: Decision | null = null;
    if (made.seat === seat && made.type !== "concede") {
      const legal = legalFor(state, seat, defs);
      if (legal.filter((intent) => intent.type !== "concede").length > 1) {
        decision = { state, legal, made, later: [] };
        decisions.push(decision);
      }
    }
    let next: GameState;
    try {
      next = apply(state, made, defs);
    } catch (error) {
      if (!isIllegalIntentError(error)) throw error;
      warning = `Replay is outdated: move ${step + 1} is no longer legal; reviewed up to it.`;
      if (decision !== null) decisions.pop();
      break;
    }
    const expected = checkpoints.get(step + 1);
    if (expected !== undefined && expected !== hashState(next)) {
      warning = `Replay is outdated: the state diverges at move ${step + 1}; reviewed up to it.`;
      break;
    }

    const showdown = state.showdown;
    if (
      decision !== null &&
      showdown !== null &&
      (made.type === "passFocus" || made.type === "passPriority") &&
      decision.legal.some((intent) => RESPONSE_PLAYS.has(intent.type)) &&
      state.battlefields.find((field) => field.card === showdown.battlefield)?.controller === seat
    ) {
      held = { field: showdown.battlefield, decision };
    } else if (decision !== null && RESPONSE_PLAYS.has(made.type)) {
      held = null;
    }
    if (held !== null && next.showdown?.battlefield !== held.field) {
      const field = next.battlefields.find((candidate) => candidate.card === held!.field);
      if (field !== undefined && field.controller !== seat) {
        held.decision.later.push(
          `Held a Reaction and then lost ${nameOf(state, defs, held.field)}`,
        );
      }
      held = null;
    }
    state = next;
  }
  return {
    defs,
    persona: personaFor(replay, options),
    replay,
    options,
    decisions,
    warning,
  };
}

/** A jogada do planejador contra pessoas, só com a projeção do assento. */
export function searchPlay(
  game: Pick<ReviewGame, "defs" | "persona" | "replay" | "options">,
  state: GameState,
  legal: readonly IntentInput[],
  budget: number,
): IntentInput {
  const { seat, seed } = game.options;
  const brain = createPlannerBrain(game.persona, {
    matchId: "review",
    profile: catalogProfile(game.persona),
    ownDeck: game.replay.config.players[seat],
    budget,
    againstPerson: true,
  });
  const input = botInput(state, seat, game.defs, {
    rng: botRng(stableHash32(`persona-review:${seed}`), seat, state.seq),
    legal,
  });
  return drainSearch(brain.search(input));
}

/** Ids citados na decisão pendente: o assento pode estar vendo essas cartas. */
function idsIn(value: unknown, into: Set<string>): Set<string> {
  if (typeof value === "string") into.add(value);
  else if (value !== null && typeof value === "object") {
    for (const item of Object.values(value)) idsIn(item, into);
  }
  return into;
}

/**
 * Um mundo coerente com o que o assento viu: troca as identidades das cartas
 * que ele não vê (mão, Main Deck e Facedown do oponente; a ordem dos próprios
 * decks). Os ids ficam, então decisões pendentes e a chain continuam valendo.
 * As cartas sorteadas são as que sobraram das listas reais, o que só a
 * continuação usa: o planejador nunca vê este estado.
 */
export function resampleHidden(
  state: GameState,
  seat: Seat,
  defs: CardDefinitionMap,
  rng: RngState,
): GameState {
  let current = rng;
  const cards = { ...state.cards };
  const pinned = idsIn(state.pendingDecision, new Set<string>());
  const unseen = (id: CardInstanceId) =>
    !pinned.has(id) && cards[id]!.seenBy?.includes(seat) !== true;
  const permute = (ids: readonly CardInstanceId[]) => {
    const free = ids.filter(unseen);
    const mixed = shuffle(
      current,
      free.map((id) => cards[id]!.defId),
    );
    current = mixed.rng;
    free.forEach((id, at) => {
      cards[id] = { ...cards[id]!, defId: mixed.items[at]! };
    });
  };

  const foe = opponentOf(seat);
  const theirs = state.players[foe];
  const facedown = state.battlefields.flatMap((field) =>
    [field.facedown, ...(field.facedownExtra ?? [])].filter(
      (id): id is CardInstanceId =>
        typeof id === "string" && cards[id]!.controller === foe && unseen(id),
    ),
  );
  const pool = [...theirs.hand, ...theirs.mainDeck].filter(unseen);
  // 811: uma carta Facedown só pode ser uma com Hidden.
  for (const id of facedown) {
    const hidden = [id, ...pool].filter((other) =>
      defs[cards[other]!.defId]?.keywords?.some((keyword) => keyword.id === "hidden"),
    );
    if (hidden.length === 0) continue;
    const draw = nextInt(current, hidden.length);
    current = draw.rng;
    const picked = hidden[draw.value]!;
    const mine = cards[id]!.defId;
    cards[id] = { ...cards[id]!, defId: cards[picked]!.defId };
    cards[picked] = { ...cards[picked]!, defId: mine };
  }
  permute(pool);
  permute(theirs.runeDeck);
  permute(state.players[seat].mainDeck);
  permute(state.players[seat].runeDeck);
  const next = nextInt(current, 0x7fffffff);
  return { ...state, cards, rng: seedRng(next.value) };
}

function actingSeat(legal: Readonly<Record<Seat, readonly IntentInput[]>>): Seat | null {
  return SEATS.find((seat) => legal[seat].some((intent) => intent.type !== "concede")) ?? null;
}

/** Quem a máquina de estados espera primeiro; no setup, p1 antes de p2. */
function actorOrder(state: GameState): readonly Seat[] {
  const first =
    state.pendingDecision?.seat ??
    (state.chain.items.length > 0 ? state.chain.priority : null) ??
    state.showdown?.focus ??
    (state.turn.phase === "main" ? state.turn.turnPlayer : "p1");
  return [first, opponentOf(first)];
}

/**
 * Uma jogada da heurística. Em vez de um dry run por opção (`legalIntents`),
 * ela escolhe entre os candidatos e só a escolhida é conferida; ilegal, sai da
 * lista e a heurística escolhe de novo. Várias vezes mais rápido.
 */
export function heuristicStep(
  state: GameState,
  defs: CardDefinitionMap,
  botSeed: number,
): GameState | null {
  for (const seat of actorOrder(state)) {
    let candidates = candidateIntents(state, seat, defs, DEFAULT_RULES).filter(
      (intent) => intent.type !== "concede",
    );
    while (candidates.length > 0) {
      const input = botInput(state, seat, defs, {
        rng: botRng(botSeed, seat, state.seq),
        legal: candidates,
      });
      const chosen = heuristicBot.choose(input);
      try {
        return apply(state, chosen, defs);
      } catch (error) {
        if (!isIllegalIntentError(error)) throw error;
        const rest = candidates.filter((intent) => intent !== chosen);
        if (rest.length === candidates.length) throw error;
        candidates = rest;
      }
    }
  }
  return null;
}

function start(world: GameState, intent: IntentInput, defs: CardDefinitionMap): GameState | null {
  try {
    return applyIntent(world, intent, defs, DEFAULT_RULES).state;
  } catch (error) {
    if (isIllegalIntentError(error)) return null;
    throw error;
  }
}

/**
 * Vitórias da melhor menos as da feita no mesmo mundo e com a mesma seed (1
 * vitória, 0,5 partida que não acaba); `null` se uma das jogadas não vale nele.
 */
function pairedPlayout(
  world: GameState,
  better: IntentInput,
  made: IntentInput,
  seat: Seat,
  defs: CardDefinitionMap,
  botSeed: number,
): number | null {
  const first = start(world, better, defs);
  const second = start(world, made, defs);
  if (first === null || second === null) return null;
  // Os dois ramos no mesmo estado seguem iguais até o fim.
  if (hashState(first) === hashState(second)) return 0;
  const finish = (from: GameState): number => {
    let state = from;
    for (let step = 0; step < MAX_PLAYOUT_STEPS && state.status.kind !== "finished"; step++) {
      const next = heuristicStep(state, defs, botSeed);
      if (next === null) break;
      state = next;
    }
    if (state.status.kind !== "finished") return 0.5;
    return state.status.winner === seat ? 1 : 0;
  };
  return finish(first) - finish(second);
}

export interface Comparison {
  readonly diff: number;
  readonly ci95: readonly [number, number];
}

/**
 * Diferença pareada com IC95% de Agresti e Min: meio resultado discordante a
 * mais de cada lado, para poucas continuações iguais não virarem certeza.
 */
export function pairedInterval(deltas: readonly number[]): Comparison {
  const n = deltas.length;
  const sum = deltas.reduce((total, delta) => total + delta, 0);
  const squares = deltas.reduce((total, delta) => total + delta * delta, 0);
  const mean = sum / (n + 2);
  const error = Math.sqrt(Math.max(0, (squares + 1) / (n + 2) - mean * mean) / (n + 2));
  return {
    diff: n === 0 ? 0 : sum / n,
    ci95: [Math.max(-1, mean - Z_95 * error), Math.min(1, mean + Z_95 * error)],
  };
}

/**
 * Até `games` continuações. Na metade, se a jogada da busca não está ganhando,
 * para: não é uma perda a apontar, e as continuações são o gasto da revisão.
 */
function compare(game: ReviewGame, decision: Decision, better: IntentInput): Comparison | null {
  const { seat, seed, games } = game.options;
  const deltas: number[] = [];
  let sum = 0;
  for (let k = 0; k < games; k += 1) {
    if (k === Math.ceil(games / 2) && sum <= 0) break;
    const key = `persona-review:${seed}:${decision.state.seq}:${k}`;
    const world = resampleHidden(decision.state, seat, game.defs, seedRng(stableHash32(key)));
    const botSeed = stableHash32(`${key}:bots`);
    const delta = pairedPlayout(world, better, decision.made, seat, game.defs, botSeed);
    if (delta === null) continue;
    deltas.push(delta);
    sum += delta;
  }
  return deltas.length === 0 ? null : pairedInterval(deltas);
}

function nameOf(state: GameState, defs: CardDefinitionMap, id: string): string {
  const card = state.cards[id as CardInstanceId];
  return (card === undefined ? undefined : defs[card.defId]?.name) ?? "a card";
}

export function describeIntent(
  state: GameState,
  defs: CardDefinitionMap,
  intent: IntentInput,
): string {
  const name = (id: string) => nameOf(state, defs, id);
  const names = (ids: readonly string[]) => ids.map(name).join(", ");
  switch (intent.type) {
    case "playCard": {
      const def = defs[state.cards[intent.cardId as CardInstanceId]?.defId ?? ""];
      const where = intent.location?.kind === "battlefield" ? name(intent.location.id) : "the Base";
      const at = def?.type === "unit" ? ` to ${where}` : "";
      return `Play ${name(intent.cardId)}${at}`;
    }
    case "hide":
      return `Hide ${name(intent.cardId)} at ${name(intent.battlefieldId)}`;
    case "activateAbility":
      return `Activate ${name(intent.sourceId)} (${intent.abilityId})`;
    case "activateRune":
      return `${intent.ability === "exhaust" ? "Exhaust" : "Recycle"} ${name(intent.runeId)}`;
    case "standardMove": {
      const to =
        intent.destination.kind === "battlefield" ? name(intent.destination.id) : "the Base";
      return `Move ${names(intent.unitIds)} to ${to}`;
    }
    case "mulligan":
      return intent.cardIds.length === 0 ? "Keep hand" : `Mulligan ${names(intent.cardIds)}`;
    case "decide": {
      const chosen = [...idsIn(intent, new Set<string>())]
        .filter((value) => state.cards[value as CardInstanceId] !== undefined)
        .map(name);
      const { seat: _seat, type: _type, decisionId: _id, ...answer } = intent;
      void [_seat, _type, _id];
      return `Choose ${chosen.length > 0 ? chosen.join(", ") : JSON.stringify(answer)}`;
    }
    case "passPriority":
      return "Pass priority";
    case "passFocus":
      return "Pass focus";
    case "endTurn":
      return "End Turn";
    default:
      return intent.type;
  }
}

/** A mesma jogada com cópias iguais das cartas conta como a mesma. */
function signature(state: GameState, intent: IntentInput): string {
  const locationOf = (id: CardInstanceId): string => {
    const field = state.battlefields.find(
      (candidate) => candidate.units.includes(id) || candidate.gear.includes(id),
    );
    if (field !== undefined) return field.card;
    for (const seat of SEATS) {
      const player = state.players[seat];
      for (const zone of ["hand", "base", "championZone", "trash", "legendZone"] as const) {
        if (player[zone].includes(id)) return `${seat}.${zone}`;
      }
    }
    return "other";
  };
  const visit = (value: unknown): unknown => {
    if (typeof value === "string") {
      const card = state.cards[value as CardInstanceId];
      if (card === undefined) return value;
      return `${card.defId}|${locationOf(card.id)}|${card.exhausted}|${card.damage}`;
    }
    if (Array.isArray(value)) return value.map((item) => JSON.stringify(visit(item))).sort();
    if (value === null || typeof value !== "object") return value;
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, visit(item)]),
    );
  };
  return JSON.stringify(visit(bare(intent)));
}

/** O ataque vence a partida se o oponente só passar a vez. */
function wins(state: GameState, move: IntentInput, seat: Seat, defs: CardDefinitionMap): boolean {
  let next: GameState;
  try {
    next = applyIntent(state, move, defs, DEFAULT_RULES).state;
  } catch (error) {
    if (isIllegalIntentError(error)) return false;
    throw error;
  }
  for (let step = 0; step < 60; step++) {
    if (next.status.kind === "finished") return next.status.winner === seat;
    if (next.showdown === null && next.chain.items.length === 0 && next.pendingDecision === null) {
      return false;
    }
    const legal = { p1: legalFor(next, "p1", defs), p2: legalFor(next, "p2", defs) };
    const actor = actingSeat(legal);
    if (actor === null) return false;
    const pass = legal[actor].find(
      (intent) => intent.type === "passFocus" || intent.type === "passPriority",
    );
    const intent =
      pass ??
      heuristicBot.choose(
        botInput(next, actor, defs, { rng: botRng(0, actor, next.seq), legal: legal[actor] }),
      );
    next = apply(next, intent, defs);
  }
  return false;
}

/** Um Standard Move que vence a partida agora, ou `null`. */
export function winningAttack(
  state: GameState,
  legal: readonly IntentInput[],
  seat: Seat,
  defs: CardDefinitionMap,
): IntentInput | null {
  const attacks = [
    ...legal.filter((intent) => intent.type === "standardMove"),
    ...attackMoves(state, seat, legal, defs, DEFAULT_RULES),
  ];
  return attacks.find((move) => wins(state, move, seat, defs)) ?? null;
}

/** Carta ou habilidade que ainda dava para pagar (Add não conta). */
function isPayable(state: GameState, defs: CardDefinitionMap, intent: IntentInput): boolean {
  if (intent.type === "playCard") return true;
  if (intent.type !== "activateAbility") return false;
  const card = state.cards[intent.sourceId as CardInstanceId];
  const ability = card && defs[card.defId]?.abilities?.find((a) => a.id === intent.abilityId);
  return ability?.kind !== "activated" || !isAddAbility(ability);
}

interface Flags {
  readonly reasons: string[];
  readonly suggested: IntentInput | null;
}

function flagsOf(game: ReviewGame, decision: Decision): Flags {
  const { state, legal, made } = decision;
  const { seat } = game.options;
  const reasons = [...decision.later];
  let suggested: IntentInput | null = null;
  if (made.type === "endTurn") {
    const lethal = winningAttack(state, legal, seat, game.defs);
    if (lethal !== null) {
      reasons.unshift("Missed a winning attack");
      suggested = lethal;
    }
    const payable = legal.filter((intent) => isPayable(state, game.defs, intent));
    if (payable.length > 0) {
      const list = [...new Set(payable.map((intent) => describeIntent(state, game.defs, intent)))];
      reasons.push(`Ended the turn with payable options: ${list.join("; ")}`);
      suggested ??= payable[0]!;
    }
  }
  return { reasons, suggested };
}

/** Revisa uma decisão; `null` quando não há o que apontar. */
export function reviewDecision(
  game: ReviewGame,
  index: number,
): { readonly item: ReviewItem | null; readonly differs: boolean } {
  const decision = game.decisions[index]!;
  const { state, legal, made } = decision;
  const { budget, longBudget } = game.options;
  const describe = (intent: IntentInput) => describeIntent(state, game.defs, intent);
  const flags = flagsOf(game, decision);
  const long = searchPlay(game, state, legal, longBudget);
  const differs = signature(state, long) !== signature(state, made);
  const comparison = differs ? compare(game, decision, long) : null;
  const reasons = [...flags.reasons];
  const losing = comparison !== null && comparison.diff > 0;
  if (losing) {
    const production = searchPlay(game, state, legal, budget);
    reasons.push(
      signature(state, production) === signature(state, long)
        ? "The production search also finds the better move"
        : signature(state, production) === signature(state, made)
          ? "The production search plays the same move; only the long search finds better"
          : `The production search would play: ${describe(production)}`,
    );
  }
  if (!losing && flags.reasons.length === 0) return { item: null, differs };
  const points = (value: number) => Math.round(value * 1000) / 10;
  const better = differs ? long : flags.suggested;
  return {
    differs,
    item: {
      turn: state.turn.number,
      seq: state.seq,
      played: describe(made),
      better: better === null ? null : describe(better),
      diff: comparison === null ? null : points(comparison.diff),
      ci95: comparison === null ? null : [points(comparison.ci95[0]), points(comparison.ci95[1])],
      reasons,
    },
  };
}

/** Perdas com IC95% acima de zero primeiro, depois pela diferença. */
function byLoss(a: ReviewItem, b: ReviewItem): number {
  const sure = (item: ReviewItem) => Number(item.ci95 !== null && item.ci95[0] > 0);
  const lethal = (item: ReviewItem) => Number(item.reasons.includes("Missed a winning attack"));
  return (
    sure(b) - sure(a) || (b.diff ?? 0) - (a.diff ?? 0) || lethal(b) - lethal(a) || a.seq - b.seq
  );
}

export function buildReport(
  game: ReviewGame,
  results: readonly ReturnType<typeof reviewDecision>[],
): ReviewReport {
  const { seat, seed, games, budget, longBudget } = game.options;
  return {
    seat,
    seed,
    games,
    budget,
    longBudget,
    decisions: game.decisions.length,
    differing: results.filter((result) => result.differs).length,
    warning: game.warning,
    items: results.flatMap((result) => (result.item === null ? [] : [result.item])).sort(byLoss),
  };
}

export function reviewReplay(replay: MatchReplay, options: ReviewOptions): ReviewReport {
  const game = loadReview(replay, options);
  return buildReport(
    game,
    game.decisions.map((_, index) => reviewDecision(game, index)),
  );
}

export function formatReport(report: ReviewReport): string {
  const signed = (value: number) => `${value > 0 ? "+" : ""}${value.toFixed(1)}`;
  const lines = [
    `Seat ${report.seat}: ${report.decisions} decisions, ${report.differing} differ from the long search, ${report.items.length} flagged (${report.games} playouts, budget ${report.budget}/${report.longBudget}, seed ${report.seed})`,
    ...(report.warning === null ? [] : [report.warning]),
  ];
  report.items.forEach((item, at) => {
    const loss =
      item.diff === null
        ? "not measured"
        : `${signed(item.diff)} pp [${signed(item.ci95![0])}, ${signed(item.ci95![1])}]`;
    lines.push(
      "",
      `${at + 1}. Turn ${item.turn}, seq ${item.seq}: ${loss}`,
      `   Played: ${item.played}`,
      ...(item.better === null ? [] : [`   Better: ${item.better}`]),
      ...item.reasons.map((reason) => `   - ${reason}`),
    );
  });
  return lines.join("\n");
}

export function readReplay(file: string): MatchReplay {
  const parsed = matchReplaySchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
  if (!parsed.success) {
    // Só os caminhos: os valores podem ter nomes de jogadores.
    const paths = parsed.error.issues.map((issue) => issue.path.join(".")).slice(0, 5);
    throw new Error(`Not a replay file (invalid: ${paths.join(", ")})`);
  }
  return parsed.data;
}

interface Job {
  readonly index: number;
}

type Result = ReturnType<typeof reviewDecision> & Job;

/** Reparte as decisões entre `jobs` processos, uma de cada vez. */
async function reviewParallel(
  game: ReviewGame,
  jobs: number,
  args: readonly string[],
): Promise<ReturnType<typeof reviewDecision>[]> {
  const results: ReturnType<typeof reviewDecision>[] = new Array(game.decisions.length);
  let next = 0;
  let done = 0;
  const run = () =>
    new Promise<void>((resolve, reject) => {
      const child = fork(fileURLToPath(import.meta.url), [...args, "--worker"]);
      const feed = () => {
        if (next >= game.decisions.length) return void child.disconnect();
        child.send({ index: next++ } satisfies Job);
      };
      child.on("message", (message) => {
        if (message === "ready") return feed();
        const { index, item, differs } = message as Result;
        results[index] = { item, differs };
        done += 1;
        process.stderr.write(`\r${done}/${game.decisions.length} decisions`);
        feed();
      });
      child.on("error", reject);
      child.on("exit", (code) =>
        code === 0 ? resolve() : reject(new Error(`Review worker exited with code ${code}`)),
      );
    });
  await Promise.all(Array.from({ length: Math.min(jobs, game.decisions.length) }, run));
  process.stderr.write("\n");
  return results;
}

async function main(argv: readonly string[]): Promise<void> {
  const args = argv.filter((arg) => arg !== "--");
  const { values } = parseArgs({
    args,
    options: {
      replay: { type: "string" },
      seat: { type: "string" },
      games: { type: "string" },
      seed: { type: "string" },
      jobs: { type: "string" },
      budget: { type: "string" },
      "long-budget": { type: "string" },
      persona: { type: "string" },
      json: { type: "boolean" },
      worker: { type: "boolean" },
    },
  });
  const { replay: file, seat } = values;
  if (file === undefined || (seat !== "p1" && seat !== "p2")) {
    throw new Error("Usage: persona-review --replay=<file.json> --seat=p1|p2 [--json]");
  }
  const count = (name: string, value: string | undefined, fallback: number): number => {
    if (value === undefined) return fallback;
    const number = Number(value);
    if (!Number.isInteger(number) || number < 1) throw new Error(`--${name} must be >= 1`);
    return number;
  };
  const budget = count("budget", values.budget, DEFAULT_REVIEW_OPTIONS.budget);
  const options: ReviewOptions = {
    seat,
    budget,
    longBudget: count("long-budget", values["long-budget"], budget * 10),
    games: count("games", values.games, DEFAULT_REVIEW_OPTIONS.games),
    seed: count("seed", values.seed, DEFAULT_REVIEW_OPTIONS.seed),
    ...(values.persona === undefined ? {} : { personaId: values.persona }),
  };
  const game = loadReview(readReplay(file), options);

  if (values.worker) {
    process.on("message", ({ index }: Job) => {
      process.send!({ index, ...reviewDecision(game, index) } satisfies Result);
    });
    process.send!("ready");
    return;
  }

  const jobs = count("jobs", values.jobs, 2);
  const results =
    jobs === 1
      ? game.decisions.map((_, index) => reviewDecision(game, index))
      : await reviewParallel(game, jobs, args);
  const report = buildReport(game, results);
  console.log(values.json ? JSON.stringify(report, null, 2) : formatReport(report));
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
