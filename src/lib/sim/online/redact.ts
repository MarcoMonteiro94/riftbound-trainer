/**
 * Redação da fronteira do servidor (F7 D2, seção 8.1): o que um assento pode
 * ver de um `GameState` completo, de `legalIntents` e do log de intents.
 *
 * Nada aqui transporta estado cru: `MatchSnapshot`/`WireLogEntry` saem só com
 * a projeção do assento (ou a projeção de espectador, sem assento), defs
 * conhecidas e eventos redigidos por `projectLogEntry`.
 */

import {
  DEFAULT_RULES,
  HIDDEN_DEF_ID,
  legalIntents,
  projectLogEntry,
  projectSpectatorEvents as projectSpectatorGameEvents,
  projectSpectatorState,
  projectState,
  visibleCards,
  type ApplyResult,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type EngineRules,
  type GameEvent,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { getCardCatalog, resolveCardArtMap, type CardArtMap } from "@/lib/sim/cards";
import {
  DEFAULT_CARDBACK_ID,
  DEFAULT_PLAYMAT_ID,
  normalizeSeatCosmetics,
  type SeatCosmetics,
} from "@/lib/cosmetics";
import type {
  AltArtMap,
  HistoryView,
  MatchClocks,
  MatchCosmetics,
  MatchMode,
  MatchSnapshot,
  PresenceView,
  RematchView,
  SeatCosmeticsView,
  WireLogEntry,
} from "./protocol";

export const EMPTY_HISTORY_VIEW: HistoryView = {
  canUndo: false,
  canRedo: false,
  position: 0,
  total: 0,
};

/**
 * The definitions the viewer knows: every visible card in its projected view,
 * the setup battlefield options its projection keeps for the viewer (#973) and
 * the cards its redacted log saw (they may have since left the view). Never
 * the definition of a card only known from a hidden zone.
 */
export function knownDefs(
  view: GameState,
  defs: CardDefinitionMap,
  seen?: Readonly<Record<string, string>>,
): CardDefinitionMap {
  const known: Record<string, CardDefinition> = {};
  for (const card of Object.values(view.cards)) {
    if (card.defId === HIDDEN_DEF_ID) continue;
    const def = defs[card.defId];
    if (def !== undefined) known[card.defId] = def;
  }
  for (const options of Object.values(view.setup?.options ?? {})) {
    for (const defId of options) {
      const def = defs[defId];
      if (def !== undefined) known[defId] = def;
    }
  }
  for (const defId of Object.values(seen ?? {})) {
    const def = defs[defId];
    if (def !== undefined) known[defId] = def;
  }
  return known;
}

/**
 * Advances the viewer's known definitions with the last redacted log entry:
 * the defs visible in `view` plus those in `seen`, over what was already
 * known. Returns the cumulative map and only the newly known defs.
 */
export function advanceKnownDefs(
  previous: CardDefinitionMap,
  view: GameState,
  defs: CardDefinitionMap,
  seen?: Readonly<Record<string, string>>,
): {
  readonly defs: CardDefinitionMap;
  readonly defsAdded: Readonly<Record<string, CardDefinition>>;
} {
  const current = knownDefs(view, defs, seen);
  const next: Record<string, CardDefinition> = { ...previous };
  const defsAdded: Record<string, CardDefinition> = {};
  for (const [defId, def] of Object.entries(current)) {
    if (next[defId] === undefined) defsAdded[defId] = def;
    next[defId] = def;
  }
  return { defs: next, defsAdded };
}

/** DefIds carried only by cards hidden from the viewer in `state`. */
function hiddenOnlyDefIds(state: GameState, visible: ReadonlySet<CardInstanceId>): Set<string> {
  const visibleDefs = new Set<string>();
  const hiddenDefs = new Set<string>();
  for (const [rawId, card] of Object.entries(state.cards)) {
    if (visible.has(rawId as CardInstanceId)) visibleDefs.add(card.defId);
    else hiddenDefs.add(card.defId);
  }
  for (const defId of visibleDefs) hiddenDefs.delete(defId);
  hiddenDefs.delete(HIDDEN_DEF_ID);
  return hiddenDefs;
}

/**
 * Server-side assertion: the strict legal list of `seat` must never name a
 * hidden card id or a defId only hidden cards carry. Throws on a server bug
 * (a test fails); never used to filter the list silently.
 */
export function assertLegalRedacted(
  state: GameState,
  seat: Seat,
  legal: readonly IntentInput[],
): void {
  const visible = visibleCards(state, seat);
  const hiddenIds = new Set<string>();
  for (const id of Object.keys(state.cards)) {
    if (!visible.has(id as CardInstanceId)) hiddenIds.add(id);
  }
  const hiddenDefs = hiddenOnlyDefIds(state, visible);
  const leaked = new Set<string>();
  const walk = (value: unknown): void => {
    if (typeof value === "string") {
      if (hiddenIds.has(value) || hiddenDefs.has(value)) leaked.add(value);
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
      return;
    }
    if (value !== null && typeof value === "object") {
      for (const [key, item] of Object.entries(value)) {
        walk(key);
        walk(item);
      }
    }
  };
  walk(legal);
  if (leaked.size > 0) {
    throw new Error(
      `Online redaction bug: legal intents for ${seat} mention hidden information (${[...leaked].join(", ")})`,
    );
  }
}

/**
 * The strict server-side legal intents of `seat`, checked for hidden ids and
 * defIds before they can reach a snapshot.
 */
export function legalForSeat(
  state: GameState,
  seat: Seat,
  defs: CardDefinitionMap,
  rules: EngineRules = DEFAULT_RULES,
): IntentInput[] {
  const legal = legalIntents(state, seat, defs, rules);
  assertLegalRedacted(state, seat, legal);
  return legal;
}

/** One applied server intent, kept internally for redacting the log per seat. */
export interface RedactedHistoryEntry {
  readonly before: GameState;
  readonly result: ApplyResult;
}

/** The redacted log entry of one applied intent for one viewer. */
export function wireLogEntryFor(
  before: GameState,
  result: ApplyResult,
  viewer: Seat,
): WireLogEntry {
  return projectLogEntry(before, result, viewer);
}

/** The redacted log of `history` as `viewer` may read it. */
export function redactLog(
  history: readonly RedactedHistoryEntry[],
  viewer: Seat,
): readonly WireLogEntry[] {
  return history.map((entry) => wireLogEntryFor(entry.before, entry.result, viewer));
}

/** The union of what a redacted log showed the viewer, for `knownDefs`. */
export function seenFromLog(log: readonly WireLogEntry[]): Readonly<Record<string, string>> {
  const seen: Record<string, string> = {};
  for (const entry of log) Object.assign(seen, entry.seen);
  return seen;
}

export function defaultClocks(): MatchClocks {
  return { actionDeadlineAt: {}, disconnectDeadlineAt: {} };
}

export function defaultPresence(): PresenceView {
  return {
    seats: {
      p1: { connected: true, name: "Player 1" },
      p2: { connected: true, name: "Player 2" },
    },
    spectators: 0,
  };
}

export function idleRematch(): RematchView {
  return { status: "idle", votes: [] };
}

/** Cosméticos de cada assento com fallback Archive Gold. */
export function cosmeticsView(
  source?: Partial<Record<Seat, SeatCosmetics>> | MatchCosmetics,
): MatchCosmetics {
  const normalized = (seat: Seat): SeatCosmeticsView =>
    normalizeSeatCosmetics(source?.[seat] ?? undefined);
  return { p1: normalized("p1"), p2: normalized("p2") };
}

export const DEFAULT_MATCH_COSMETICS: MatchCosmetics = Object.freeze({
  p1: { playmat: DEFAULT_PLAYMAT_ID, cardback: DEFAULT_CARDBACK_ID },
  p2: { playmat: DEFAULT_PLAYMAT_ID, cardback: DEFAULT_CARDBACK_ID },
});

/**
 * Alt art visível para um viewer: só cartas cuja definição está na projeção
 * (`HIDDEN_DEF_ID` nunca entra) e só a URL resolvida do dono. Nunca leva o
 * mapa do deck oculto nem dados de carta oculta.
 */
export function visibleAltArt(
  view: GameState,
  defs: CardDefinitionMap,
  seatUrls: Partial<Record<Seat, Readonly<Record<string, string>>>>,
): AltArtMap {
  const out: Record<Seat, Record<string, string>> = { p1: {}, p2: {} };
  for (const card of Object.values(view.cards)) {
    if (card.defId === HIDDEN_DEF_ID) continue;
    const def = defs[card.defId];
    if (def === undefined) continue;
    const url = seatUrls[card.owner]?.[def.name];
    if (url !== undefined) out[card.owner][def.name] = url;
  }
  return out;
}

/** Resolve os mapas de alt art por assento (nome → URL oficial) para o snapshot. */
export function resolveSeatAltArts(
  cardArts: Partial<Record<Seat, CardArtMap>> | undefined,
): Partial<Record<Seat, Readonly<Record<string, string>>>> {
  const catalog = getCardCatalog();
  return {
    ...(cardArts?.p1 === undefined ? {} : { p1: resolveCardArtMap(cardArts.p1, catalog) }),
    ...(cardArts?.p2 === undefined ? {} : { p2: resolveCardArtMap(cardArts.p2, catalog) }),
  };
}

export interface MatchSnapshotInputs {
  readonly matchId: string;
  readonly state: GameState;
  readonly defs: CardDefinitionMap;
  readonly viewer: Seat;
  readonly legal: readonly IntentInput[];
  readonly log: readonly WireLogEntry[];
  readonly clocks?: MatchClocks;
  readonly presence?: PresenceView;
  readonly rematch?: RematchView;
  /** Monotonic wire seq (defaults to the engine state seq). */
  readonly seq?: number;
  readonly practice?: boolean;
  readonly history?: HistoryView;
  readonly mode?: MatchMode;
  readonly cosmetics?: MatchCosmetics | Partial<Record<Seat, SeatCosmetics>>;
  readonly altArt?: AltArtMap;
}

/** Builds one seat's `MatchSnapshot` from the server state and redacted pieces. */
export function buildMatchSnapshot(inputs: MatchSnapshotInputs): MatchSnapshot {
  const view = projectState(inputs.state, inputs.viewer);
  return {
    matchId: inputs.matchId,
    seq: inputs.seq ?? inputs.state.seq,
    view,
    defs: knownDefs(view, inputs.defs, seenFromLog(inputs.log)),
    legal: inputs.legal,
    log: inputs.log,
    clocks: inputs.clocks ?? defaultClocks(),
    presence: inputs.presence ?? defaultPresence(),
    rematch: inputs.rematch ?? idleRematch(),
    practice: inputs.practice ?? false,
    history: inputs.history ?? EMPTY_HISTORY_VIEW,
    mode: inputs.mode ?? "casual",
    cosmetics: cosmeticsView(inputs.cosmetics),
    altArt: inputs.altArt ?? { p1: {}, p2: {} },
  };
}

/** Events of one applied intent as an open spectator may read them (#929). */
export function projectSpectatorEvents(
  before: GameState,
  after: GameState,
  events: readonly GameEvent[],
): readonly GameEvent[] {
  return projectSpectatorGameEvents(before, after, events);
}

/** The redacted log entry of one applied intent for a spectator (`seen` empty). */
export function wireLogEntryForSpectator(before: GameState, result: ApplyResult): WireLogEntry {
  return {
    intent: { type: result.intent.type, seat: result.intent.seat },
    events: projectSpectatorEvents(before, result.state, result.events),
    seen: {},
  };
}

export interface SpectatorSnapshotInputs {
  readonly matchId: string;
  readonly state: GameState;
  readonly defs: CardDefinitionMap;
  readonly log: readonly WireLogEntry[];
  readonly clocks?: MatchClocks;
  readonly presence?: PresenceView;
  readonly rematch?: RematchView;
  readonly seq?: number;
  readonly practice?: boolean;
  readonly history?: HistoryView;
  readonly mode?: MatchMode;
  readonly cosmetics?: MatchCosmetics | Partial<Record<Seat, SeatCosmetics>>;
  readonly altArt?: AltArtMap;
}

/** Builds the read-only `MatchSnapshot` a spectator receives (`legal: []`, no `seen`). */
export function buildSpectatorSnapshot(inputs: SpectatorSnapshotInputs): MatchSnapshot {
  const view = projectSpectatorState(inputs.state);
  return {
    matchId: inputs.matchId,
    seq: inputs.seq ?? inputs.state.seq,
    view,
    defs: knownDefs(view, inputs.defs, {}),
    legal: [],
    log: inputs.log,
    clocks: inputs.clocks ?? defaultClocks(),
    presence: inputs.presence ?? defaultPresence(),
    rematch: inputs.rematch ?? idleRematch(),
    practice: inputs.practice ?? false,
    history: inputs.history ?? EMPTY_HISTORY_VIEW,
    mode: inputs.mode ?? "casual",
    cosmetics: cosmeticsView(inputs.cosmetics),
    altArt: inputs.altArt ?? { p1: {}, p2: {} },
  };
}
