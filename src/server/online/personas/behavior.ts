/**
 * Comportamento puro das personas (issue #1315): escolha da persona na fila,
 * timing de jogada, desistência de partida perdida, decisão de Rematch e
 * construção do `BotInput`. A persona só enxerga a própria projeção
 * (`projectState`) e os intents legais que o host calcula — nunca o estado
 * completo. Nada aqui altera os bots fixos de "Play vs Bot".
 */

import {
  DEFAULT_RULES,
  type CardDefinitionMap,
  type EngineRules,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import {
  botInput,
  botRng,
  createHeuristicBot,
  type Bot,
  type BotInput,
  type HeuristicWeights,
} from "@/lib/sim/ai";
import { findTournamentDeck, type DeckList, type TournamentDeck } from "@/lib/sim/cards";
import type { Persona } from "./catalog";

/** Amplitude máxima do ruído da heurística (a mesma da escala dos níveis). */
const MAX_PERSONA_NOISE = 20;
const SURRENDER_DEFICIT = 3;

export interface PersonaSettings {
  /** Desligado por padrão: sem a flag nenhuma persona entra na fila. */
  readonly enabled: boolean;
  /** Partidas simultâneas com persona (cota; cheia, o ticket segue como hoje). */
  readonly maxConcurrentMatches: number;
  /** Espera mínima/máxima do ticket Casual antes da persona entrar (sorteada). */
  readonly waitMinMs: number;
  readonly waitMaxMs: number;
  /** Multiplicador da faixa de tempo por jogada (1 = valores do catálogo). */
  readonly turnTimeScale: number;
  /** Override de teste/local da chance de recusar Rematch; null = valor da persona. */
  readonly rematchRefuseRate: number | null;
}

export const DEFAULT_PERSONA_SETTINGS: PersonaSettings = Object.freeze({
  enabled: false,
  maxConcurrentMatches: 3,
  waitMinMs: 20_000,
  waitMaxMs: 30_000,
  turnTimeScale: 1,
  rematchRefuseRate: null,
});

/** 32-bit FNV-1a over a short ASCII key; stable across processes and platforms. */
export function stableHash32(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function personaNoise(persona: Persona): number {
  const skill = Math.min(100, Math.max(0, persona.skill));
  return ((100 - skill) / 100) * MAX_PERSONA_NOISE;
}

/** The persona's heuristic player: own style weights and noise from skill. */
export function createPersonaChooser(persona: Persona): Bot {
  return createHeuristicBot(persona.style, {
    noise: personaNoise(persona),
    name: `persona:${persona.id}`,
  });
}

export function personaSeedOf(persona: Persona, matchId: string): number {
  return stableHash32(`persona:${persona.id}:${matchId}`);
}

export interface PersonaInputOptions {
  /** Match id mixes the bot seed; only the persona-seat projection is exposed. */
  readonly matchId?: string;
  readonly rng?: BotInput["rng"];
  readonly rules?: EngineRules;
  /** Host-computed legal intents for this seat; avoids recomputing them. */
  readonly legal?: readonly IntentInput[];
}

/** The only view a persona gets: the host's `botInput` projection of its seat. */
export function buildPersonaInput(
  state: GameState,
  seat: Seat,
  defs: CardDefinitionMap,
  persona: Persona,
  options: PersonaInputOptions = {},
): BotInput {
  const seed = personaSeedOf(persona, options.matchId ?? "match");
  const rng = options.rng ?? botRng(seed, seat, state.seq);
  return botInput(state, seat, defs, {
    rng,
    rules: options.rules ?? DEFAULT_RULES,
    ...(options.legal === undefined ? {} : { legal: options.legal }),
  });
}

/**
 * A persona gives up a clearly lost match based only on what it can see:
 * the opponent is close to the winning score and ahead by `SURRENDER_DEFICIT`.
 */
export function shouldPersonaConcede(view: GameState, seat: Seat): boolean {
  if (view.status.kind === "finished") return false;
  const opponent = seat === "p1" ? "p2" : "p1";
  const ownPoints = view.players[seat].points;
  const opponentPoints = view.players[opponent].points;
  return opponentPoints >= view.victoryScore - 2 && opponentPoints - ownPoints >= SURRENDER_DEFICIT;
}

/** Picks a legal intent for the persona from its own projected input. */
export function choosePersonaIntent(input: BotInput, persona: Persona): IntentInput {
  const legal = input.legal.filter((intent) => intent.type !== "concede");
  if (legal.length === 0) {
    const concede = input.legal.find((intent) => intent.type === "concede");
    if (concede !== undefined) return concede;
  }
  if (shouldPersonaConcede(input.view, input.seat)) {
    const concede = input.legal.find((intent) => intent.type === "concede");
    if (concede !== undefined) return concede;
  }
  return createPersonaChooser(persona).choose(input);
}

export function personaActionableCount(legal: readonly IntentInput[]): number {
  // Concede is always available; it is not a move on the board.
  return legal.filter((intent) => intent.type !== "concede").length;
}

export interface PersonaDelayOptions {
  readonly persona: Persona;
  /** Non-concede legal intents at the decision point. */
  readonly optionCount: number;
  readonly actionTimeoutMs: number;
  readonly scale?: number;
  /** Deterministic 0..1 sample for the small variance inside the range. */
  readonly sample?: number;
}

/**
 * Human-like pacing: forced moves (one option) land at the range minimum,
 * decisions with more options take longer (up to the range maximum) and the
 * result is clamped under the server action clock so it never times out.
 */
export function personaTurnDelayMs(options: PersonaDelayOptions): number {
  const { persona, actionTimeoutMs } = options;
  const min = Math.max(0, persona.turnTimeMs.minMs);
  const max = Math.max(min, persona.turnTimeMs.maxMs);
  const span = max - min;
  const optionCount = Math.max(1, options.optionCount);
  const sample = Math.min(1, Math.max(0, options.sample ?? 0.5));
  let delay = min;
  if (optionCount > 1) {
    const difficulty = Math.min(1, (optionCount - 1) / 6);
    const variance = 0.9 + 0.1 * sample;
    delay = min + span * Math.min(1, difficulty * variance);
  }
  const scale =
    options.scale !== undefined && Number.isFinite(options.scale) && options.scale >= 0
      ? options.scale
      : 1;
  const scaled = delay * scale;
  const cap =
    actionTimeoutMs > 0 ? Math.max(0, actionTimeoutMs - Math.min(250, actionTimeoutMs * 0.2)) : 0;
  return Math.max(0, Math.min(Math.round(scaled), Math.round(cap)));
}

/** Deterministic per-match Rematch answer, with an optional test/local override. */
export function personaAcceptsRematch(
  persona: Persona,
  matchId: string,
  overrideRate: number | null = null,
): boolean {
  const raw = overrideRate ?? persona.rematchRefuseRate;
  const rate = Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0;
  if (rate <= 0) return true;
  if (rate >= 1) return false;
  const fraction = stableHash32(`rematch:${persona.id}:${matchId}`) / 0x1_0000_0000;
  return fraction >= rate;
}

export function personaRematchDelayMs(persona: Persona, scale = 1): number {
  const base = Math.max(400, persona.turnTimeMs.minMs);
  const safeScale = Number.isFinite(scale) && scale >= 0 ? scale : 1;
  return Math.max(0, Math.round(base * safeScale));
}

export function isPersonaActiveAt(persona: Persona, now: number): boolean {
  const hour = new Date(now).getUTCHours();
  const { startHour, endHour } = persona.activeHours;
  if (startHour <= endHour) return hour >= startHour && hour < endHour;
  return hour >= startHour || hour < endHour;
}

export interface PersonaPickOptions {
  readonly personas: readonly Persona[];
  readonly now: number;
  readonly lastPersonaId?: string;
  /** Deterministic 0..1 source (default Math.random; server only). */
  readonly random?: () => number;
}

/**
 * Chooses an active persona, never the last one the player faced. If every
 * active candidate is the last one, falls back to any active persona; if none
 * are active at this hour (should not happen with the catalog), uses all.
 */
export function pickPersona(options: PersonaPickOptions): Persona | null {
  const all = options.personas;
  if (all.length === 0) return null;
  const random = options.random ?? Math.random;
  const active = all.filter((persona) => isPersonaActiveAt(persona, options.now));
  const poolBase = active.length > 0 ? active : all;
  const withoutLast = poolBase.filter((persona) => persona.id !== options.lastPersonaId);
  const pool = withoutLast.length > 0 ? withoutLast : all;
  const index = Math.min(pool.length - 1, Math.max(0, Math.floor(random() * pool.length)));
  return pool[index] ?? null;
}

/** The tournament deck list behind a persona (its public deck name is the nick). */
export function personaTournamentDeck(persona: Persona): TournamentDeck {
  const deck = findTournamentDeck(persona.tournamentDeckId);
  if (deck === undefined) {
    throw new Error(`Persona ${persona.id} points to unknown deck ${persona.tournamentDeckId}`);
  }
  return deck;
}

export function personaDeckList(persona: Persona): DeckList {
  const deck = personaTournamentDeck(persona);
  return {
    legend: deck.legend,
    champion: deck.champion,
    mainDeck: deck.mainDeck,
    runes: deck.runes,
    battlefields: deck.battlefields,
  };
}

/** Styles exported for tests/future evolution parts. */
export function personaStyle(persona: Persona): HeuristicWeights {
  return persona.style;
}
