/**
 * Modo rápido das personas (#1317/#1318): joga lotes persona x persona sem
 * espera (sem timers/relógio de jogada) no mesmo motor, com a mesma projeção
 * de assento, o mesmo jogador plugável e as mesmas seeds determinísticas do
 * servidor. Cada partida terminada vira um `MatchHistoryInput` com a marca
 * interna `p1_persona_id`/`p2_persona_id` (e pode ser gravada no `OnlineStore`
 * ou em Postgres para calibrar os pontos e o aprendizado).
 *
 * Fora do servidor online: não tem rede, React, DB nem relógio global; o
 * chamador injeta seed, timestamp base e o sink de gravação.
 */

import { createHash } from "node:crypto";
import {
  DEFAULT_RULES,
  applyIntent,
  createGame,
  isIllegalIntentError,
  legalIntents,
  SEATS,
  type CardDefinitionMap,
  type EngineRules,
  type GameConfigInput,
  type GameEndReason,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import {
  tournamentDeckConfig,
  tournamentDeckDefinitions,
  type TournamentDeck,
} from "@/lib/sim/cards";
import { seasonFor, type DeckMeta, type MatchHistoryInput, type MatchMode } from "@/lib/sim/online";
import {
  buildPersonaInput,
  DEFAULT_PERSONA_PLAYER,
  personaTournamentDeck,
  searchPersonaIntent,
  stableHash32,
  type PersonaPlayer,
} from "./behavior";
import { PERSONAS, type Persona } from "./catalog";
import {
  catalogProfile,
  drainSearch,
  openPersonaBrain,
  type PersonaBrain,
  type PersonaMatchProfile,
} from "./planner-player";

const TRUSTED = { trusted: true } as const;
export const DEFAULT_FAST_MAX_STEPS = 2_000;
export const DEFAULT_FAST_GAMES_PER_CYCLE = 276; // C(24, 2)
export const DEFAULT_FAST_GAMES = 1_104; // 4 full pair cycles of the 24 personas

export interface PersonaFastMatchOptions {
  readonly p1: Persona;
  readonly p2: Persona;
  readonly matchId: string;
  readonly seed: number;
  readonly maxSteps?: number;
  readonly rules?: EngineRules;
  readonly player?: PersonaPlayer;
  /** Orçamento do planejador dos dois assentos; padrão: o do servidor. */
  readonly budget?: number;
  /** Pesos e erro de cada assento; padrão: o perfil do catálogo (versão 0). */
  readonly profiles?: Readonly<Record<Seat, PersonaMatchProfile>>;
  /** Deck de torneio de cada assento; padrão: o do catálogo da persona. */
  readonly deckIds?: Readonly<Record<Seat, string>>;
  /**
   * Chamado antes de cada jogada aplicada; `true` para a partida aqui (para
   * medir um ponto específico, como o primeiro ataque).
   */
  readonly onStep?: (seat: Seat, intent: IntentInput, state: GameState) => boolean;
}

export interface PersonaFastMatchOutcome {
  readonly finished: boolean;
  readonly winner: Seat | null;
  readonly reason: GameEndReason | null;
  readonly steps: number;
  readonly turns: number;
  readonly error: string | null;
  readonly config: GameConfigInput;
  readonly defs: CardDefinitionMap;
  readonly state: GameState;
  /** As jogadas aplicadas, na ordem (o replay do engine as reproduz). */
  readonly log: readonly IntentInput[];
}

function actingSeat(state: GameState, legal: Readonly<Record<Seat, readonly IntentInput[]>>): Seat {
  const acting = SEATS.filter((seat) => legal[seat]!.some((intent) => intent.type !== "concede"));
  if (
    acting.length === 2 &&
    (state.turn.phase === "battlefield" || state.turn.phase === "mulligan")
  ) {
    return acting[0]!;
  }
  if (acting.length !== 1) {
    throw new Error(`persona fast match: expected one seat to act, got [${acting.join(", ")}]`);
  }
  return acting[0]!;
}

/** Engine config and definitions for one persona x persona match at `seed`. */
export function personaFastMatchSetup(
  p1: Persona,
  p2: Persona,
  seed: number,
  deckIds?: Readonly<Record<Seat, string>>,
): { readonly config: GameConfigInput; readonly defs: CardDefinitionMap } {
  const deck1 = personaTournamentDeck(p1, deckIds?.p1);
  const deck2 = personaTournamentDeck(p2, deckIds?.p2);
  const config: GameConfigInput = {
    seed,
    mode: "duel",
    players: { p1: tournamentDeckConfig(deck1), p2: tournamentDeckConfig(deck2) },
    setup: "interactive",
  };
  const defs: CardDefinitionMap = {
    ...tournamentDeckDefinitions(deck1),
    ...tournamentDeckDefinitions(deck2),
  };
  return { config, defs };
}

/**
 * Plays one persona x persona match at full speed. Both personas see only
 * their own projection (`buildPersonaInput`), use their own persona RNG seed
 * derived from `matchId` and the pluggable player (heuristic by default).
 */
export function playPersonaFastMatch(options: PersonaFastMatchOptions): PersonaFastMatchOutcome {
  const rules = options.rules ?? DEFAULT_RULES;
  const maxSteps = options.maxSteps ?? DEFAULT_FAST_MAX_STEPS;
  const player = options.player ?? DEFAULT_PERSONA_PLAYER;
  const { config, defs } = personaFastMatchSetup(
    options.p1,
    options.p2,
    options.seed,
    options.deckIds,
  );
  const brainFor = (seat: Seat): PersonaBrain => {
    const persona = seat === "p1" ? options.p1 : options.p2;
    return openPersonaBrain(player, persona, {
      matchId: options.matchId,
      profile: options.profiles?.[seat] ?? catalogProfile(persona),
      ownDeck: config.players[seat],
      ...(options.budget === undefined ? {} : { budget: options.budget }),
    });
  };
  const brains: Partial<Record<Seat, PersonaBrain>> = {};
  let state = createGame(config, defs, rules);
  const log: IntentInput[] = [];
  let error: string | null = null;
  while (state.status.kind !== "finished" && log.length < maxSteps && error === null) {
    // Fast calibration path: compute the acting seat's legal list first and
    // skip the other seat whenever only one can act (all normal phases,
    // pending decisions and chain priority). Setup computes both.
    let seat: Seat;
    let seatLegal: readonly IntentInput[];
    try {
      if (state.pendingDecision !== null) {
        seat = state.pendingDecision.seat;
        seatLegal = legalIntents(state, seat, defs, rules, TRUSTED);
      } else if (state.status.kind === "setup") {
        const legal = {
          p1: legalIntents(state, "p1", defs, rules, TRUSTED),
          p2: legalIntents(state, "p2", defs, rules, TRUSTED),
        };
        seat = actingSeat(state, legal);
        seatLegal = legal[seat];
      } else {
        const preferred = state.chain.priority ?? state.showdown?.focus ?? state.turn.turnPlayer;
        const preferredLegal = legalIntents(state, preferred, defs, rules, TRUSTED);
        if (preferredLegal.some((intent) => intent.type !== "concede")) {
          seat = preferred;
          seatLegal = preferredLegal;
        } else {
          const other: Seat = preferred === "p1" ? "p2" : "p1";
          const otherLegal = legalIntents(state, other, defs, rules, TRUSTED);
          const legal = {
            p1: preferred === "p1" ? preferredLegal : otherLegal,
            p2: preferred === "p2" ? preferredLegal : otherLegal,
          };
          seat = actingSeat(state, legal);
          seatLegal = legal[seat];
        }
      }
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught);
      break;
    }
    const persona = seat === "p1" ? options.p1 : options.p2;
    try {
      const input = buildPersonaInput(state, seat, defs, persona, {
        matchId: options.matchId,
        rules,
        legal: seatLegal,
      });
      const brain = (brains[seat] ??= brainFor(seat));
      const intent: IntentInput = drainSearch(
        searchPersonaIntent(input, persona, options.matchId, brain),
      );
      if (intent.seat !== seat) {
        error = `persona ${persona.id} answered for ${intent.seat} instead of ${seat}`;
        break;
      }
      if (options.onStep?.(seat, intent, state) === true) break;
      state = applyIntent(state, intent, defs, rules, TRUSTED).state;
      log.push(intent);
    } catch (caught) {
      if (isIllegalIntentError(caught) || caught instanceof Error) {
        error = caught.message;
      } else {
        error = String(caught);
      }
      break;
    }
  }
  const status = state.status;
  return {
    finished: error === null && status.kind === "finished",
    winner: error === null && status.kind === "finished" ? status.winner : null,
    reason: error === null && status.kind === "finished" ? status.reason : null,
    steps: log.length,
    turns: state.turn.number,
    error,
    config,
    defs,
    state,
    log,
  };
}

/** All unordered persona pairs in catalog order. */
export function personaPairs(
  personas: readonly Persona[],
): readonly (readonly [Persona, Persona])[] {
  const pairs: [Persona, Persona][] = [];
  for (let i = 0; i < personas.length; i += 1) {
    for (let j = i + 1; j < personas.length; j += 1) {
      pairs.push([personas[i]!, personas[j]!]);
    }
  }
  return pairs;
}

function deterministicUuid(key: string): string {
  const hex = createHash("sha256").update(key).digest("hex");
  const variant = ((parseInt(hex.slice(16, 18), 16) & 0x3f) | 0x80).toString(16).padStart(2, "0");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(18, 20)}-${hex.slice(20, 32)}`;
}

/** Fixture pair for game `index`: cycles all pairs; swaps seats on odd cycles. */
export function personaFastPairFor(
  personas: readonly Persona[],
  index: number,
): readonly [Persona, Persona] | null {
  const pairs = personaPairs(personas);
  if (pairs.length === 0) return null;
  const cycle = Math.floor(index / pairs.length);
  const pair = pairs[index % pairs.length]!;
  return cycle % 2 === 0 ? pair : [pair[1], pair[0]];
}

/** Seed for one game of the batch (uint32, deterministic from base seed and index). */
export function personaFastMatchSeed(seed: number, index: number): number {
  return stableHash32(`persona-fast:${seed}:${index}`);
}

export interface PersonaFastRecord {
  readonly index: number;
  readonly matchId: string;
  readonly roomId: string;
  readonly seed: number;
  readonly mode: MatchMode;
  readonly p1: Persona;
  readonly p2: Persona;
  readonly p1DeckId: string;
  readonly p2DeckId: string;
  readonly winnerSeat: Seat | null;
  readonly winnerPersonaId: string | null;
  readonly reason: GameEndReason | null;
  readonly steps: number;
  readonly turns: number;
  readonly finished: boolean;
  readonly error: string | null;
  /** Present for finished matches: same shape/mark as online history. */
  readonly history: MatchHistoryInput | null;
}

function deckMetaFor(persona: Persona, deck: TournamentDeck): DeckMeta {
  return {
    source: "custom",
    deckId: null,
    name: persona.nick,
    legend: deck.legend,
    champion: deck.champion,
  };
}

function historyFor(
  options: {
    readonly index: number;
    readonly matchId: string;
    readonly roomId: string;
    readonly mode: MatchMode;
    readonly now: number;
  },
  p1: Persona,
  p2: Persona,
  deckIds: Readonly<Record<Seat, string>>,
  outcome: PersonaFastMatchOutcome,
): MatchHistoryInput | null {
  if (!outcome.finished || outcome.winner === null || outcome.reason === null) return null;
  const finishedAt = options.now + options.index * 1_000;
  const durationMs = Math.max(1_000, outcome.steps * 100);
  const startedAt = finishedAt - durationMs;
  return {
    matchId: options.matchId,
    roomId: options.roomId,
    rematchOf: null,
    mode: options.mode,
    season: seasonFor(finishedAt),
    startedAt,
    finishedAt,
    durationMs,
    endReason: outcome.reason,
    winnerSeat: outcome.winner,
    p1AccountId: null,
    p2AccountId: null,
    p1PersonaId: p1.id,
    p2PersonaId: p2.id,
    winnerAccountId: null,
    p1Deck: deckMetaFor(p1, personaTournamentDeck(p1, deckIds.p1)),
    p2Deck: deckMetaFor(p2, personaTournamentDeck(p2, deckIds.p2)),
    createdAt: finishedAt,
  };
}

/** Com que deck e com que perfil uma persona entra numa partida. */
export interface PersonaLineup {
  readonly deckId: string;
  readonly profile: PersonaMatchProfile;
}

export interface PersonaFastBatchOptions {
  readonly personas?: readonly Persona[];
  readonly games?: number;
  /** First global game index (sharding keeps pair cycles/seat parity stable). */
  readonly startIndex?: number;
  readonly seed?: number;
  readonly mode?: MatchMode;
  readonly maxSteps?: number;
  readonly player?: PersonaPlayer;
  /**
   * Deck e perfil (versão atual) de cada persona, lidos no começo de cada
   * partida. Padrão: deck do catálogo e pesos base.
   */
  readonly lineupFor?: (persona: Persona) => PersonaLineup | Promise<PersonaLineup>;
  /** Base timestamp (ms) for match records; default caller supplies `Date.now()`. */
  readonly now?: number;
  /** Called for each game in order (also for unfinished ones with history null). */
  readonly onGame?: (record: PersonaFastRecord) => void | Promise<void>;
}

export interface PersonaFastBatchResult {
  readonly records: readonly PersonaFastRecord[];
  readonly games: number;
  readonly finished: number;
  readonly unfinished: number;
  readonly errors: number;
}

/**
 * Runs a batch of persona x persona matches without any turn delay. Matches
 * are seeded deterministically from `seed` and each pair cycles all persona
 * pairs, swapping seats on odd cycles.
 */
export async function runPersonaFastBatch(
  options: PersonaFastBatchOptions = {},
): Promise<PersonaFastBatchResult> {
  const personas = options.personas ?? PERSONAS;
  const games = Math.max(0, Math.trunc(options.games ?? DEFAULT_FAST_GAMES));
  const startIndex = Math.max(0, Math.trunc(options.startIndex ?? 0));
  const seed = Math.trunc(options.seed ?? 1);
  const mode: MatchMode = options.mode ?? "ranked";
  const baseNow = options.now ?? Date.now();
  const records: PersonaFastRecord[] = [];
  let finished = 0;
  let errors = 0;
  for (let offset = 0; offset < games; offset += 1) {
    const index = startIndex + offset;
    const pair = personaFastPairFor(personas, index);
    if (pair === null) break;
    const [p1, p2] = pair;
    const matchSeed = personaFastMatchSeed(seed, index);
    const matchId = deterministicUuid(`persona-fast:${seed}:${index}:match`);
    const roomId = deterministicUuid(`persona-fast:${seed}:${index}:room`);
    const lineups =
      options.lineupFor === undefined
        ? null
        : { p1: await options.lineupFor(p1), p2: await options.lineupFor(p2) };
    const deckIds = {
      p1: lineups?.p1.deckId ?? p1.tournamentDeckId,
      p2: lineups?.p2.deckId ?? p2.tournamentDeckId,
    };
    const outcome = playPersonaFastMatch({
      p1,
      p2,
      matchId,
      seed: matchSeed,
      deckIds,
      ...(lineups === null ? {} : { profiles: { p1: lineups.p1.profile, p2: lineups.p2.profile } }),
      ...(options.maxSteps === undefined ? {} : { maxSteps: options.maxSteps }),
      ...(options.player === undefined ? {} : { player: options.player }),
    });
    const history = historyFor(
      { index, matchId, roomId, mode, now: baseNow },
      p1,
      p2,
      deckIds,
      outcome,
    );
    const record: PersonaFastRecord = {
      index,
      matchId,
      roomId,
      seed: matchSeed,
      mode,
      p1,
      p2,
      p1DeckId: deckIds.p1,
      p2DeckId: deckIds.p2,
      winnerSeat: outcome.winner,
      winnerPersonaId: outcome.winner === null ? null : outcome.winner === "p1" ? p1.id : p2.id,
      reason: outcome.reason,
      steps: outcome.steps,
      turns: outcome.turns,
      finished: outcome.finished,
      error: outcome.error,
      history,
    };
    records.push(record);
    if (outcome.finished) finished += 1;
    else errors += 1;
    if (options.onGame !== undefined) await options.onGame(record);
  }
  return {
    records,
    games: records.length,
    finished,
    unfinished: records.length - finished,
    errors,
  };
}

export interface PersonaFastPersonaStats {
  readonly personaId: string;
  readonly nick: string;
  readonly deckId: string;
  readonly deckName: string;
  readonly games: number;
  readonly wins: number;
  readonly losses: number;
  readonly winRate: number;
  readonly asP1: { readonly games: number; readonly wins: number };
  readonly asP2: { readonly games: number; readonly wins: number };
}

export interface PersonaFastDeckStats {
  readonly deckId: string;
  readonly deckName: string;
  readonly event: string;
  readonly placement: number;
  readonly players: number;
  /** Non-mirror games (one win for the winner deck, one loss for the loser). */
  readonly games: number;
  readonly wins: number;
  readonly losses: number;
  readonly winRate: number;
  /** Same-deck matchups excluded from the win rate above. */
  readonly mirrorGames: number;
}

export interface PersonaFastSummary {
  readonly games: number;
  readonly finished: number;
  readonly unfinished: number;
  readonly personas: readonly PersonaFastPersonaStats[];
  readonly decks: readonly PersonaFastDeckStats[];
}

function winRate(wins: number, games: number): number {
  return games === 0 ? 0 : wins / games;
}

/** Aggregates wins by persona and by deck (mirrors excluded from deck rate). */
export function summarizePersonaFastRecords(
  records: readonly PersonaFastRecord[],
  personas: readonly Persona[] = PERSONAS,
): PersonaFastSummary {
  const personaRows = new Map<
    string,
    {
      persona: Persona;
      deck: TournamentDeck;
      games: number;
      wins: number;
      asP1Games: number;
      asP1Wins: number;
      asP2Games: number;
      asP2Wins: number;
    }
  >();
  for (const persona of personas) {
    personaRows.set(persona.id, {
      persona,
      deck: personaTournamentDeck(persona),
      games: 0,
      wins: 0,
      asP1Games: 0,
      asP1Wins: 0,
      asP2Games: 0,
      asP2Wins: 0,
    });
  }
  const deckRows = new Map<
    string,
    { deck: TournamentDeck; games: number; wins: number; losses: number; mirrorGames: number }
  >();
  let finished = 0;
  for (const record of records) {
    if (!record.finished || record.winnerSeat === null) continue;
    finished += 1;
    const p1Stats = personaRows.get(record.p1.id);
    const p2Stats = personaRows.get(record.p2.id);
    if (p1Stats === undefined || p2Stats === undefined) continue;
    p1Stats.games += 1;
    p2Stats.games += 1;
    p1Stats.asP1Games += 1;
    p2Stats.asP2Games += 1;
    if (record.winnerSeat === "p1") {
      p1Stats.wins += 1;
      p1Stats.asP1Wins += 1;
    } else {
      p2Stats.wins += 1;
      p2Stats.asP2Wins += 1;
    }
    // O deck de cada partida (a persona pode ter trocado de deck).
    const deck1 = personaTournamentDeck(record.p1, record.p1DeckId);
    const deck2 = personaTournamentDeck(record.p2, record.p2DeckId);
    if (deck1.id === deck2.id) {
      const row = deckRows.get(deck1.id) ?? {
        deck: deck1,
        games: 0,
        wins: 0,
        losses: 0,
        mirrorGames: 0,
      };
      row.mirrorGames += 1;
      deckRows.set(deck1.id, row);
      continue;
    }
    for (const [deck, won] of [
      [deck1, record.winnerSeat === "p1"],
      [deck2, record.winnerSeat === "p2"],
    ] as const) {
      const row = deckRows.get(deck.id) ?? {
        deck,
        games: 0,
        wins: 0,
        losses: 0,
        mirrorGames: 0,
      };
      row.games += 1;
      if (won) row.wins += 1;
      else row.losses += 1;
      deckRows.set(deck.id, row);
    }
  }
  const personaStats: PersonaFastPersonaStats[] = [...personaRows.values()].map((row) => ({
    personaId: row.persona.id,
    nick: row.persona.nick,
    deckId: row.deck.id,
    deckName: row.deck.name,
    games: row.games,
    wins: row.wins,
    losses: row.games - row.wins,
    winRate: winRate(row.wins, row.games),
    asP1: { games: row.asP1Games, wins: row.asP1Wins },
    asP2: { games: row.asP2Games, wins: row.asP2Wins },
  }));
  personaStats.sort(
    (a, b) => b.winRate - a.winRate || b.wins - a.wins || a.personaId.localeCompare(b.personaId),
  );
  const deckStats: PersonaFastDeckStats[] = [...deckRows.values()]
    .map((row) => ({
      deckId: row.deck.id,
      deckName: row.deck.name,
      event: row.deck.event,
      placement: row.deck.placement,
      players: row.deck.players,
      games: row.games,
      wins: row.wins,
      losses: row.losses,
      winRate: winRate(row.wins, row.games),
      mirrorGames: row.mirrorGames,
    }))
    .sort((a, b) => b.winRate - a.winRate || b.games - a.games || a.deckId.localeCompare(b.deckId));
  return {
    games: records.length,
    finished,
    unfinished: records.length - finished,
    personas: personaStats,
    decks: deckStats,
  };
}

/**
 * Validates and records one stripped fast match into an `OnlineStore`-like
 * sink: history row with persona marks, plus Ranked Elo when `mode` is ranked.
 * Both calls are idempotent by matchId.
 */
export async function recordPersonaFastMatch(
  store: {
    recordMatchHistory(input: MatchHistoryInput): Promise<unknown>;
    recordRankedMatch?(input: {
      readonly matchId: string;
      readonly accountP1: string;
      readonly accountP2: string;
      readonly winnerSeat: Seat;
      readonly reason: GameEndReason;
      readonly now: number;
    }): Promise<unknown>;
  },
  record: PersonaFastRecord,
  rankedIdOf: (personaId: string) => string,
): Promise<void> {
  if (record.history === null) return;
  await store.recordMatchHistory(record.history);
  if (record.mode === "ranked" && store.recordRankedMatch !== undefined) {
    if (record.winnerSeat === null || record.reason === null) return;
    await store.recordRankedMatch({
      matchId: record.matchId,
      accountP1: rankedIdOf(record.p1.id),
      accountP2: rankedIdOf(record.p2.id),
      winnerSeat: record.winnerSeat,
      reason: record.reason,
      now: record.history.finishedAt,
    });
  }
}
