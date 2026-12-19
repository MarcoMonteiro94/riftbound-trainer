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
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import {
  MatchSession,
  PROTOCOL_VERSION,
  idleRematch,
  type MatchProgress,
  type RejectionCode,
  type RoomRecord,
  type ServerMessage,
} from "@/lib/sim/online";
import { SEATS } from "./room-support";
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
  const snapshot = rt.snapshotFor(room, viewer);
  const previous = room.sentDefs[viewer] ?? {};
  const defsAdded: Record<string, (typeof snapshot.defs)[string]> = {};
  for (const [defId, def] of Object.entries(snapshot.defs)) {
    if (previous[defId] === undefined) defsAdded[defId] = def;
  }
  room.sentDefs[viewer] = snapshot.defs;
  const entry =
    snapshot.log[snapshot.log.length - 1] ?? session.entryFor(viewer, snapshot.log.length - 1);
  return {
    type: "state",
    v: PROTOCOL_VERSION,
    matchId: session.matchId,
    seq: snapshot.seq,
    view: snapshot.view,
    legal: snapshot.legal,
    defsAdded,
    entry,
    clocks: snapshot.clocks,
    presence: snapshot.presence,
    rematch: snapshot.rematch,
  };
}

export async function startMatch(
  rt: RoomRuntime,
  room: ActiveRoom,
  options: StartMatchOptions = {},
): Promise<void> {
  const p1 = room.resolvedDecks.p1;
  const p2 = room.resolvedDecks.p2;
  if (p1 === undefined || p2 === undefined) throw new Error("Both seats need a deck to start");
  const seed = options.seed ?? room.seed ?? randomBytes(4).readUInt32BE(0);
  const config: GameConfigInput = {
    seed,
    mode: "duel",
    players: { p1: p1.config, p2: p2.config },
    setup: "interactive",
  };
  const defs: CardDefinitionMap = { ...p1.defs, ...p2.defs };
  const matchId = rt.newMatchId();
  const deckLists = structuredClone({ p1: p1.list, p2: p2.list });
  const frozenConfig = structuredClone(config);
  const session = MatchSession.fromConfig(frozenConfig, defs, deckLists, { matchId });
  await rt.store.createMatch({
    id: matchId,
    roomId: room.record.id,
    rematchOf: options.rematchOf ?? null,
    config: frozenConfig,
    deckLists,
    defsHash: hashValue(defs),
    createdAt: rt.now(),
  });
  const nextRecord: RoomRecord = { ...room.record, currentMatchId: matchId };
  await rt.store.updateRoom(nextRecord);
  room.session = session;
  room.seed = seed;
  room.status = "playing";
  room.sentDefs = {};
  room.rematch = idleRematch();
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

  const beforeSeq = session.state.seq;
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
  const intents = session.reconstructIntents();
  const applied = intents[intents.length - 1];
  if (applied === undefined) throw new Error("Applied intent was not recorded");
  let stored: boolean;
  try {
    stored = await rt.store.appendIntent(session.matchId, envelope.expectedSeq, applied, progress);
  } catch (error) {
    rt.onError(error);
    stored = false;
  }
  if (!stored) {
    // Write-through: roll the in-memory session back to the state before this intent.
    if (room.session === session) {
      room.session = MatchSession.fromConfig(session.config, session.defs, undefined, {
        initialIntents: intents.slice(0, -1),
        matchId: session.matchId,
      });
    }
    return {
      ok: false,
      code: "storage_error",
      message: "The match could not be saved",
      seq: beforeSeq,
    };
  }

  if (finished) room.status = "finished";
  for (const viewer of SEATS) {
    const viewerConnection = room.conns[viewer];
    if (viewerConnection === undefined) continue;
    rt.send(viewerConnection, stateMessageFor(rt, room, viewer, session));
  }
  if (finished) rt.broadcastRoom(room);
  if (finished) await rt.notifyMatchFinished(room, session);
  await rt.notifyStateCommitted(room, {
    session,
    seq: result.seq,
    finished,
    intent: applied,
  });
  return { ok: true, seq: result.seq, duplicate: false };
}
