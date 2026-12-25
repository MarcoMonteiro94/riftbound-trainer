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
  heuristicBot,
  type Bot,
  type BotInput,
  type HeuristicWeights,
} from "@/lib/sim/ai";
import { findTournamentDeck, type DeckList, type TournamentDeck } from "@/lib/sim/cards";
import type { Persona } from "./catalog";
import { deterministicDraw, stableHash32 } from "./hash";
import {
  plannerPersonaPlayer,
  type PersonaBrain,
  type PersonaPlayer,
  type PersonaSeatContext,
} from "./planner-player";
import { MAX_PERSONA_NOISE } from "./practice";
import { strongestPersonas } from "./strength";

export { stableHash32 };
export type { PersonaPlayer };
/** Cada decisão difícil (7+ opções) tem ~8% de chance de pensar 2x a 3x o teto normal. */
export const PERSONA_LONG_DECISION_CHANCE = 0.08;
/** A partir de quantas opções legais uma decisão conta como difícil. */
export const PERSONA_DIFFICULT_OPTIONS = 7;

export interface PersonaSettings {
  /** Desligado por padrão: sem a flag nenhuma persona entra na fila. */
  readonly enabled: boolean;
  /** Partidas simultâneas pessoa x persona numa fila (cota; cheia, o ticket espera). */
  readonly maxConcurrentMatches: number;
  /** Mesas simultâneas persona x persona (0 desliga; 2 por padrão quando ligadas, #1317). */
  readonly tables: number;
  /** Mesas persona x persona param enquanto uma pessoa joga (#1356). */
  readonly pauseTables: boolean;
  /** Ranked entre pessoa e persona (desligado até os pontos das personas estabilizarem, #1317). */
  readonly rankedMatches: boolean;
  /** Espera mínima/máxima do ticket Casual antes da persona entrar (sorteada). */
  readonly waitMinMs: number;
  readonly waitMaxMs: number;
  /** Multiplicador da faixa de tempo por jogada (1 = valores do catálogo). */
  readonly turnTimeScale: number;
  /** Multiplicador extra só nas mesas persona x persona (#1453). */
  readonly tableTimeScale: number;
  /** Override de teste/local da chance de recusar Rematch; null = valor da persona. */
  readonly rematchRefuseRate: number | null;
}

export const DEFAULT_PERSONA_SETTINGS: PersonaSettings = Object.freeze({
  enabled: false,
  maxConcurrentMatches: 3,
  tables: 2,
  pauseTables: true,
  rankedMatches: false,
  waitMinMs: 20_000,
  waitMaxMs: 30_000,
  turnTimeScale: 1,
  tableTimeScale: 1,
  rematchRefuseRate: null,
});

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

/**
 * #1501: contra uma pessoa, o melhor jogador sem busca: a heurística de pesos padrão, sem
 * ruído. Estilo e habilidade ficam para as mesas de personas.
 */
export const strongPersonaPlayer: PersonaPlayer = Object.freeze({
  name: "strong",
  choose(input: BotInput): IntentInput {
    return heuristicBot.choose(input);
  },
});

/**
 * O jogador só heurístico (estilo + ruído da habilidade), como as personas
 * jogavam antes do planejador (#1317). Contra pessoa vale `strongPersonaPlayer` (#1501).
 */
export const heuristicPersonaPlayer: PersonaPlayer = Object.freeze({
  name: "heuristic",
  choose(input: BotInput, persona: Persona): IntentInput {
    return createPersonaChooser(persona).choose(input);
  },
  open(persona: Persona, context: PersonaSeatContext): PersonaBrain {
    const bot = context.againstPerson ? heuristicBot : createPersonaChooser(persona);
    return {
      *search(input) {
        return bot.choose(input);
      },
    };
  },
});

export const DEFAULT_PERSONA_PLAYER: PersonaPlayer = plannerPersonaPlayer;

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

/** Deterministic per-persona + match draw for giving up a lost game. */
export function personaSurrenders(persona: Persona, matchId: string): boolean {
  const rate = Number.isFinite(persona.surrenderChance)
    ? Math.min(1, Math.max(0, persona.surrenderChance))
    : 0;
  if (rate <= 0) return false;
  if (rate >= 1) return true;
  return deterministicDraw(`surrender:${persona.id}:${matchId}`, "draw") < rate;
}

/**
 * A persona gives up only on its own turn, when the opponent is one point
 * from winning and leads by at least 4, and only when its personal draw says
 * so (never always). Uses only what the seat's projection shows.
 */
export function shouldPersonaConcede(
  view: GameState,
  seat: Seat,
  persona: Persona,
  matchId: string,
): boolean {
  if (view.status.kind !== "playing") return false;
  if (view.turn.turnPlayer !== seat) return false;
  const opponent = seat === "p1" ? "p2" : "p1";
  const ownPoints = view.players[seat].points;
  const opponentPoints = view.players[opponent].points;
  if (opponentPoints < view.victoryScore - 1) return false;
  if (opponentPoints - ownPoints < 4) return false;
  return personaSurrenders(persona, matchId);
}

/**
 * Concede obrigatório ou desistência da partida perdida; senão `null`. Contra pessoa (#1501) a
 * persona não desiste: a partida só está perdida de fato quando o engine a encerra.
 */
function personaConcession(
  input: BotInput,
  persona: Persona,
  matchId: string,
  againstPerson: boolean,
): IntentInput | null {
  const concede = input.legal.find((intent) => intent.type === "concede");
  if (concede === undefined) return null;
  if (input.legal.every((intent) => intent.type === "concede")) return concede;
  if (againstPerson) return null;
  return shouldPersonaConcede(input.view, input.seat, persona, matchId) ? concede : null;
}

/** Picks a legal intent for the persona from its own projected input. */
export function choosePersonaIntent(
  input: BotInput,
  persona: Persona,
  matchId = "match",
  player: PersonaPlayer = DEFAULT_PERSONA_PLAYER,
  againstPerson = false,
): IntentInput {
  return personaConcession(input, persona, matchId, againstPerson) ?? player.choose(input, persona);
}

/** A mesma escolha por uma sessão de assento, fatiável pelo gerador. */
export function* searchPersonaIntent(
  input: BotInput,
  persona: Persona,
  matchId: string,
  brain: PersonaBrain,
  againstPerson = false,
): Generator<unknown, IntentInput, void> {
  return personaConcession(input, persona, matchId, againstPerson) ?? (yield* brain.search(input));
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
  /** Deterministic source for the draw (persona + matchId + seq). */
  readonly matchId?: string;
  readonly seq?: number;
  /** True when this action continues the persona's previous action in the same own turn. */
  readonly continuesTurn?: boolean;
}

/** Triangular inverse CDF over [0, 1] with mode at 0.5 (more weight near the middle). */
function middleWeighted(u: number): number {
  const clamped = Math.min(1, Math.max(0, u));
  if (clamped <= 0.5) return Math.sqrt(clamped / 2);
  return 1 - Math.sqrt((1 - clamped) / 2);
}

/**
 * Human-like pacing: forced moves (one option) land at the range minimum;
 * common decisions draw anywhere in [min, max] with more weight near the
 * middle; difficult decisions (7+ options) have ~8% long "think" draws of
 * 2x-3x the maximum; an action continuing the previous action in the same
 * own turn takes 40%-60% of the maximum. Everything is deterministic from
 * persona + matchId + seq and clamped under the server action clock.
 */
export function personaTurnDelayMs(options: PersonaDelayOptions): number {
  const { persona, actionTimeoutMs } = options;
  const min = Math.max(0, persona.turnTimeMs.minMs);
  const max = Math.max(min, persona.turnTimeMs.maxMs);
  const optionCount = Math.max(1, options.optionCount);
  const key = `delay:${persona.id}:${options.matchId ?? "match"}:${options.seq ?? 0}`;
  let raw: number;
  if (options.continuesTurn === true) {
    raw = max * (0.4 + 0.2 * deterministicDraw(key, "continues"));
  } else if (optionCount <= 1) {
    raw = min;
  } else if (
    optionCount >= PERSONA_DIFFICULT_OPTIONS &&
    deterministicDraw(key, "long") < PERSONA_LONG_DECISION_CHANCE
  ) {
    raw = max * (2 + deterministicDraw(key, "long-factor"));
  } else {
    raw = min + (max - min) * middleWeighted(deterministicDraw(key, "common"));
  }
  const scale =
    options.scale !== undefined && Number.isFinite(options.scale) && options.scale >= 0
      ? options.scale
      : 1;
  const scaled = raw * scale;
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
  const fraction = deterministicDraw(`rematch:${persona.id}:${matchId}`, "draw");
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
  /** Personas already in a playing room (must not appear twice at once). */
  readonly busyPersonaIds?: ReadonlySet<string> | readonly string[];
  /**
   * #1501: o deck que cada persona joga hoje. Com ele o sorteio é para enfrentar uma pessoa;
   * sem ele, para uma mesa de personas.
   */
  readonly deckOf?: (persona: Persona) => string;
  /** Deterministic 0..1 source (default Math.random; server only). */
  readonly random?: () => number;
}

function isBusyPersona(
  busy: ReadonlySet<string> | readonly string[] | undefined,
  id: string,
): boolean {
  if (busy === undefined) return false;
  return Array.isArray(busy)
    ? (busy as readonly string[]).includes(id)
    : (busy as ReadonlySet<string>).has(id);
}

/**
 * Chooses an active free persona. Busy personas (already in a playing room)
 * are always excluded. The last faced persona is avoided whenever another
 * available persona remains; only if it is the sole free choice does it
 * return as a fallback.
 */
export function pickPersona(options: PersonaPickOptions): Persona | null {
  const all = options.personas;
  if (all.length === 0) return null;
  const random = options.random ?? Math.random;
  const free = all.filter((persona) => !isBusyPersona(options.busyPersonaIds, persona.id));
  if (free.length === 0) return null;
  if (options.deckOf !== undefined) return pickOpponentOfPerson(free, options.deckOf, options);
  const activeFree = free.filter((persona) => isPersonaActiveAt(persona, options.now));
  let pool: readonly Persona[] = activeFree.length > 0 ? activeFree : free;
  if (options.lastPersonaId !== undefined) {
    const withoutLast = pool.filter((persona) => persona.id !== options.lastPersonaId);
    if (withoutLast.length > 0) {
      pool = withoutLast;
    } else if (free.length > 1) {
      // Fallback: the last persona only comes back if it is the sole free one.
      const fallback = free.filter((persona) => persona.id !== options.lastPersonaId);
      if (fallback.length > 0) pool = fallback;
    }
  }
  return drawFrom(pool, random);
}

function drawFrom(pool: readonly Persona[], random: () => number): Persona | null {
  const index = Math.min(pool.length - 1, Math.max(0, Math.floor(random() * pool.length)));
  return pool[index] ?? null;
}

/**
 * #1501: quem enfrenta uma pessoa. A força vem antes de tudo: fora a última enfrentada (se há
 * outra livre), o grupo mais forte; o horário só vale quando não tira um deck do grupo.
 */
function pickOpponentOfPerson(
  free: readonly Persona[],
  deckOf: (persona: Persona) => string,
  options: PersonaPickOptions,
): Persona | null {
  const others = free.filter((persona) => persona.id !== options.lastPersonaId);
  const strong = strongestPersonas(others.length > 0 ? others : free, deckOf, options.personas);
  const active = strong.filter((persona) => isPersonaActiveAt(persona, options.now));
  const decks = (list: readonly Persona[]): number => new Set(list.map(deckOf)).size;
  return drawFrom(decks(active) === decks(strong) ? active : strong, options.random ?? Math.random);
}

/** The tournament deck list behind a persona. */
export function personaTournamentDeck(
  persona: Persona,
  deckId: string = persona.tournamentDeckId,
): TournamentDeck {
  const deck = findTournamentDeck(deckId);
  if (deck === undefined) {
    throw new Error(`Persona ${persona.id} points to unknown deck ${deckId}`);
  }
  return deck;
}

/** Public deck name of a persona seat: the Legend's short name, e.g. "Fiora". */
export function personaDeckName(deck: Pick<TournamentDeck, "legend">): string {
  return deck.legend.split(" - ")[0]!;
}

export function personaDeckList(persona: Persona, deckId?: string): DeckList {
  const deck = personaTournamentDeck(persona, deckId);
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
