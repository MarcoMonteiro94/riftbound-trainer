/**
 * Aplicação autoritativa de intents e início de partida nas salas online
 * (F7 I2/I3): `MatchSession` strict, persistência write-through com rollback,
 * broadcast por assento e aviso às extensões de sala.
 */

import { randomBytes } from "node:crypto";
import {
  hashValue,
  type CardDefinitionMap,
  type GameConfigInput,
  type Intent,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import {
  MatchSession,
  PROTOCOL_VERSION,
  deckMetaFromResolved,
  idleRematch,
  newSeries,
  nextGameSetup,
  seriesPhase,
  startGame,
  type HistoryProgress,
  type MatchProgress,
  type RejectionCode,
  type ResolvedDeck,
  type RoomRecord,
  type SeriesState,
  type ServerMessage,
} from "@/lib/sim/online";
import { getCardCatalog } from "@/lib/sim/cards";
import { nextRematchSeed } from "./extensions/rematch";
import { spectatorHubFor } from "./spectator-hub";
import { SEATS, reconstructDefs, resolvedFromSnapshot, snapshotFromResolved } from "./room-support";
import { broadcastSeries, publishSeries, recordSeriesGame, seriesOf, withSeries } from "./series";
import type { ActiveRoom } from "./room-types";
import type { RoomRuntime } from "./room-runtime";

export type ApplyIntentOutcome =
  | {
      readonly ok: true;
      readonly seq: number;
      readonly duplicate: boolean;
    }
  | {
      readonly ok: false;
      readonly code: RejectionCode;
      readonly message: string;
      readonly seq: number;
    };

export interface IntentEnvelopeInput {
  readonly intentId: string;
  readonly expectedSeq: number;
  readonly intent: IntentInput;
}

export interface HistoryEnvelopeInput {
  readonly kind: "undo" | "redo";
  readonly intentId: string;
  readonly expectedSeq: number;
}

interface SavedSessionHistory {
  readonly intents: readonly Intent[];
  readonly undoneIntents: readonly Intent[];
  readonly seq: number;
}

function restoreSession(session: MatchSession, saved: SavedSessionHistory): MatchSession {
  return MatchSession.fromPersisted(
    {
      id: session.matchId,
      config: session.config,
      intents: saved.intents,
      undoneIntents: saved.undoneIntents,
      seq: saved.seq,
      status: "playing",
      finalHash: null,
    },
    session.defs,
  );
}

/**
 * Reloads the authoritative session from the store the same way a resumed
 * room does (`reconstructDefs` + `MatchSession.fromPersisted`). Used when the
 * store refuses a write with `false` (memory is stale and the database is the
 * truth, #1477); `null` keeps the caller on today's `storage_error` path.
 */
async function reloadSessionFromStore(
  rt: RoomRuntime,
  room: ActiveRoom,
  matchId: string,
): Promise<MatchSession | null> {
  try {
    const match = await rt.store.getMatch(matchId);
    if (match === null) return null;
    const defs = reconstructDefs(match.deckLists);
    const restored = MatchSession.fromPersisted(match, defs);
    room.session = restored;
    room.status = restored.state.status.kind === "finished" ? "finished" : "playing";
    return restored;
  } catch (error) {
    rt.onError(error);
    return null;
  }
}

/**
 * Finishes a room whose authoritative session ended (#1477 reuses it on
 * reload). In a best of 3 the room keeps playing until the series is over.
 */
async function finishRoom(rt: RoomRuntime, room: ActiveRoom, session: MatchSession): Promise<void> {
  const series = await recordSeriesGame(rt, room, session);
  room.status = series === "continues" ? "playing" : "finished";
  room.historyAvailable = false;
  await rt.syncFinishedRoomExpiry(room);
  await rt.notifyMatchFinished(room, session);
  rt.broadcastRoom(room);
}

/** Broadcasts a reloaded authoritative session and runs the matching hooks. */
async function publishReloadedSession(
  rt: RoomRuntime,
  room: ActiveRoom,
  session: MatchSession,
): Promise<void> {
  const finished = session.state.status.kind === "finished";
  if (finished) await finishRoom(rt, room, session);
  await rt.broadcastStateSync(room);
  if (finished) {
    const intent = session.lastIntent();
    if (intent !== undefined) {
      await rt.notifyStateCommitted(room, {
        session,
        seq: session.seq,
        finished: true,
        intent,
      });
    }
    await publishSeries(rt, room);
    rt.releaseRoomIfEmpty(room);
  }
}

export interface StartMatchOptions {
  /** New seed (rematch); omitted keeps the room seed or draws a random one. */
  readonly seed?: number;
  /** Match this one replaces (rematch), persisted on the match record. */
  readonly rematchOf?: string | null;
}

export function stateMessageFor(
  rt: RoomRuntime,
  room: ActiveRoom,
  viewer: Seat,
  session: MatchSession,
): ServerMessage {
  const delta = session.incrementalStateFor(viewer, room.sentDefs[viewer] ?? {}, {
    clocks: rt.clocks(room),
    presence: rt.presenceFor(room),
    rematch: { ...room.rematch, votes: [...room.rematch.votes] },
  });
  room.sentDefs[viewer] = delta.defs;
  return {
    type: "state",
    v: PROTOCOL_VERSION,
    matchId: delta.matchId,
    seq: delta.seq,
    view: delta.view,
    legal: delta.legal,
    defsAdded: delta.defsAdded,
    entry: delta.entry,
    clocks: delta.clocks,
    presence: delta.presence,
    rematch: delta.rematch,
    history: delta.history,
    cosmetics: delta.cosmetics,
    altArt: delta.altArt,
  };
}

/**
 * The series the next game belongs to: the running one, or a new one from the
 * registered decks (first game, or a rematch after a series).
 */
function seriesForNextGame(rt: RoomRuntime, room: ActiveRoom): SeriesState | null {
  if (room.record.series === undefined) return null;
  const state = seriesOf(room);
  if (state !== null && state.winner === null) return state;
  const p1 = room.resolvedDecks.p1;
  const p2 = room.resolvedDecks.p2;
  if (p1 === undefined || p2 === undefined) throw new Error("Both seats need a deck to start");
  return newSeries(rt.newMatchId(), {
    p1: snapshotFromResolved(p1),
    p2: snapshotFromResolved(p2),
  });
}

/** A seat's deck for a game: the registered one, or its list after sideboarding. */
function gameDeck(series: SeriesState, seat: Seat, registered: ResolvedDeck): ResolvedDeck {
  const list = series.lists[seat];
  const deck = series.decks[seat];
  if (list === deck.list) return registered;
  // Sideboarding may have changed the Chosen Champion.
  const meta = deck.meta === undefined ? {} : { meta: { ...deck.meta, champion: list.champion } };
  return resolvedFromSnapshot(seat, { ...deck, list, ...meta }, getCardCatalog());
}

/** Starts the next game of a series; false when it could not be saved. */
export async function startNextSeriesGame(rt: RoomRuntime, room: ActiveRoom): Promise<boolean> {
  const state = seriesOf(room);
  if (state === null || seriesPhase(state) !== "between") return false;
  try {
    await startMatch(rt, room, { seed: nextRematchSeed(room.seed) });
    return true;
  } catch (error) {
    rt.onError(error);
    return false;
  }
}

export async function startMatch(
  rt: RoomRuntime,
  room: ActiveRoom,
  options: StartMatchOptions = {},
): Promise<void> {
  const registeredP1 = room.resolvedDecks.p1;
  const registeredP2 = room.resolvedDecks.p2;
  if (registeredP1 === undefined || registeredP2 === undefined) {
    throw new Error("Both seats need a deck to start");
  }
  const matchId = rt.newMatchId();
  const pending = seriesForNextGame(rt, room);
  // Read before the game starts: it describes what the previous one left behind.
  const gameSetup = pending === null ? {} : nextGameSetup(pending);
  const series = pending === null ? null : startGame(pending, matchId);
  const p1 = series === null ? registeredP1 : gameDeck(series, "p1", registeredP1);
  const p2 = series === null ? registeredP2 : gameDeck(series, "p2", registeredP2);
  const seed = options.seed ?? room.seed ?? randomBytes(4).readUInt32BE(0);
  const config: GameConfigInput = {
    seed,
    mode: "duel",
    players: { p1: p1.config, p2: p2.config },
    setup: "interactive",
    ...gameSetup,
  };
  const defs: CardDefinitionMap = { ...p1.defs, ...p2.defs };
  const deckLists = structuredClone({ p1: p1.list, p2: p2.list });
  const frozenConfig = structuredClone(config);
  const cosmetics = { p1: p1.cosmetics, p2: p2.cosmetics };
  const cardArts = { p1: p1.cardArts, p2: p2.cardArts };
  const deckMeta = { p1: deckMetaFromResolved(p1), p2: deckMetaFromResolved(p2) };
  const session = MatchSession.fromConfig(frozenConfig, defs, deckLists, {
    matchId,
    cosmetics,
    cardArts,
  });
  await rt.store.createMatch({
    id: matchId,
    roomId: room.record.id,
    rematchOf: options.rematchOf ?? null,
    config: frozenConfig,
    deckLists,
    cosmetics,
    cardArts,
    deckMeta,
    defsHash: hashValue(defs),
    createdAt: rt.now(),
  });
  const started: RoomRecord = {
    ...room.record,
    currentMatchId: matchId,
    ...((options.rematchOf === undefined || options.rematchOf === null) && series === null
      ? {}
      : { expiresAt: rt.now() + rt.roomTtlMs }),
  };
  const nextRecord = series === null ? started : withSeries(started, series);
  await rt.store.updateRoom(nextRecord);
  // Whoever watched the previous series must not see the next one's decks (#1487).
  if (series !== null) spectatorHubFor(rt)?.discard(room);
  room.session = session;
  room.seed = seed;
  room.status = "playing";
  room.sentDefs = {};
  room.rematch = idleRematch();
  room.historyAvailable = undefined;
  room.finishedAt = undefined;
  room.record = nextRecord;

  rt.broadcastRoom(room);
  for (const seat of SEATS) {
    const connection = room.conns[seat];
    if (connection === undefined) continue;
    const snapshot = rt.snapshotFor(room, seat);
    room.sentDefs[seat] = snapshot.defs;
    rt.send(connection, {
      type: "matchStart",
      v: PROTOCOL_VERSION,
      snapshot,
    });
  }
  broadcastSeries(rt, room);
  await rt.notifyMatchStarted(room, session);
}

/**
 * Applies one envelope through `MatchSession` (strict), persists it with the
 * seq guard, broadcasts the redacted `state` to each seat and notifies the
 * room extensions. A duplicate `intentId` returns `duplicate: true` without
 * storing or broadcasting. Storage failure rolls the in-memory session back
 * and returns `storage_error` at the seq before the intent.
 */
export async function applyIntentEnvelope(
  rt: RoomRuntime,
  room: ActiveRoom,
  seat: Seat,
  envelope: IntentEnvelopeInput,
): Promise<ApplyIntentOutcome> {
  const session = room.session;
  if (session === null) {
    return { ok: false, code: "not_ready", message: "The match has not started", seq: 0 };
  }

  const beforeSeq = session.seq;
  const saved: SavedSessionHistory = {
    intents: session.reconstructIntents(),
    undoneIntents: session.undoneIntents(),
    seq: session.seq,
  };
  const result = session.apply(seat, {
    intentId: envelope.intentId,
    expectedSeq: envelope.expectedSeq,
    intent: envelope.intent,
  });
  if (!result.ok) {
    return { ok: false, code: result.code, message: result.message, seq: result.seq };
  }
  if (result.duplicate) {
    return { ok: true, seq: result.seq, duplicate: true };
  }

  const state = session.state;
  const finished = state.status.kind === "finished";
  const progress: MatchProgress & { readonly seq: number } = {
    seq: result.seq,
    status: finished ? "finished" : "playing",
    result: finished ? { winner: state.status.winner, reason: state.status.reason } : null,
    finalHash: finished ? session.stateHash() : null,
  };
  const applied = session.lastIntent();
  if (applied === undefined) throw new Error("Applied intent was not recorded");
  let stored = false;
  let refused = false;
  try {
    stored = await rt.store.appendIntent(session.matchId, envelope.expectedSeq, applied, progress);
    refused = !stored;
  } catch (error) {
    rt.onError(error);
    refused = false;
  }
  if (!stored) {
    if (refused) {
      // The store refused the write with `false`: the database is ahead and is
      // the truth (#1477). Reload the session like a room resume; when the
      // database moved forward, broadcast the real state and resync extensions.
      const reloaded = await reloadSessionFromStore(rt, room, session.matchId);
      if (reloaded !== null) {
        if (reloaded.seq > beforeSeq) {
          await publishReloadedSession(rt, room, reloaded);
          return { ok: true, seq: reloaded.seq, duplicate: false };
        }
      } else if (room.session === session) {
        room.session = restoreSession(session, saved);
      }
    } else if (room.session === session) {
      // Write-through: roll the in-memory session back to the state before this intent.
      room.session = restoreSession(session, saved);
    }
    return {
      ok: false,
      code: "storage_error",
      message: "The match could not be saved",
      seq: beforeSeq,
    };
  }

  if (finished) await finishRoom(rt, room, session);
  for (const viewer of SEATS) {
    const viewerConnection = room.conns[viewer];
    if (viewerConnection === undefined) continue;
    rt.send(viewerConnection, stateMessageFor(rt, room, viewer, session));
  }
  await rt.notifyStateCommitted(room, {
    session,
    seq: result.seq,
    finished,
    intent: applied,
  });
  if (finished) {
    await publishSeries(rt, room);
    rt.releaseRoomIfEmpty(room);
  }
  return { ok: true, seq: result.seq, duplicate: false };
}

/**
 * Applies an Undo or Redo in a practice room (server-authoritative, shared
 * history): validates the envelope, moves `MatchSession` deterministically,
 * persists the new applied log + redo stack with the seq guard, and broadcasts
 * a full `stateSync` snapshot (monotonic seq) to both seats and spectators.
 */
export async function applyHistoryEnvelope(
  rt: RoomRuntime,
  room: ActiveRoom,
  envelope: HistoryEnvelopeInput,
): Promise<ApplyIntentOutcome> {
  const session = room.session;
  if (session === null) {
    return { ok: false, code: "not_ready", message: "The match has not started", seq: 0 };
  }
  if (room.record.practice !== true) {
    return {
      ok: false,
      code: "not_allowed",
      message: "Undo and Redo are only available in practice rooms",
      seq: session.seq,
    };
  }
  if (room.status !== "playing" || session.state.status.kind === "finished") {
    return {
      ok: false,
      code: "not_allowed",
      message: "Undo and Redo are only available while the match is playing",
      seq: session.seq,
    };
  }
  const saved: SavedSessionHistory = {
    intents: session.reconstructIntents(),
    undoneIntents: session.undoneIntents(),
    seq: session.seq,
  };
  const result =
    envelope.kind === "undo"
      ? session.undo({ intentId: envelope.intentId, expectedSeq: envelope.expectedSeq })
      : session.redo({ intentId: envelope.intentId, expectedSeq: envelope.expectedSeq });
  if (!result.ok) {
    return { ok: false, code: result.code, message: result.message, seq: result.seq };
  }
  if (result.duplicate) return { ok: true, seq: result.seq, duplicate: true };

  const progress: HistoryProgress = {
    seq: result.seq,
    status: "playing",
    result: null,
    finalHash: null,
    intents: session.reconstructIntents(),
    undoneIntents: session.undoneIntents(),
  };
  let stored = false;
  let refused = false;
  try {
    stored = await rt.store.replaceHistory(session.matchId, envelope.expectedSeq, progress);
    refused = !stored;
  } catch (error) {
    rt.onError(error);
    refused = false;
  }
  if (!stored) {
    if (refused) {
      const reloaded = await reloadSessionFromStore(rt, room, session.matchId);
      if (reloaded !== null) {
        if (reloaded.seq > saved.seq) {
          await publishReloadedSession(rt, room, reloaded);
          return { ok: true, seq: reloaded.seq, duplicate: false };
        }
      } else if (room.session === session) {
        room.session = restoreSession(session, saved);
      }
    } else if (room.session === session) {
      room.session = restoreSession(session, saved);
    }
    return {
      ok: false,
      code: "storage_error",
      message: "The match could not be saved",
      seq: saved.seq,
    };
  }
  await rt.broadcastStateSync(room);
  return { ok: true, seq: result.seq, duplicate: false };
}
