/**
 * Handler de `rematch` (F7 I7b): voto dos dois assentos numa partida
 * encerrada. É idempotente por assento e nunca aceita espectador/socket sem
 * assento; com os dois votos inicia uma partida nova na mesma sala, com os
 * mesmos decks e tokens, seed nova e `rematchOf` apontando para a anterior.
 * Assento de persona (#1315) conta como oponente presente e responde pelo
 * fluxo de voto da extensão de persona.
 */

import { startMatch } from "../room-match";
import { rematchViewWithVote, nextRematchSeed } from "../extensions/rematch";
import { idleRematch } from "@/lib/sim/online";
import type { ActiveRoom, RoomConnection } from "../room-types";
import type { RoomRuntime } from "../room-runtime";

export type RematchVoteResult =
  | { readonly ok: true; readonly started: boolean }
  | {
      readonly ok: false;
      readonly code: "not_allowed" | "storage_error";
      readonly message: string;
    };

/**
 * Cancels pending rematch votes when one seat leaves/disconnects after the
 * result: the remaining voter must not wait forever on a seat that walked away.
 */
export async function cancelRematchVotesOnDeparture(
  rt: RoomRuntime,
  room: ActiveRoom,
): Promise<boolean> {
  if (room.status !== "finished" || room.rematch.votes.length === 0) return false;
  const nextRecord = { ...room.record, rematchVotes: [] };
  try {
    await rt.store.updateRoom(nextRecord);
  } catch (error) {
    rt.onError(error);
  }
  room.record = nextRecord;
  room.rematch = idleRematch();
  return true;
}

/** Clears votes without a departure (e.g. a persona declining the rematch). */
export async function clearRematchVotes(rt: RoomRuntime, room: ActiveRoom): Promise<void> {
  if (room.rematch.votes.length === 0 && room.rematch.status === "idle") return;
  const nextRecord = { ...room.record, rematchVotes: [] };
  try {
    await rt.store.updateRoom(nextRecord);
    room.record = nextRecord;
  } catch (error) {
    rt.onError(error);
  }
  room.rematch = idleRematch();
  rt.broadcastRematch(room);
  rt.broadcastRoom(room);
}

/**
 * Records `seat`'s rematch vote (idempotent), persists it and starts the new
 * match when both seats voted. Shared by the human handler and the persona
 * extension so both go through the same authoritative path.
 */
export async function castRematchVote(
  rt: RoomRuntime,
  room: ActiveRoom,
  seat: "p1" | "p2",
): Promise<RematchVoteResult> {
  const session = room.session;
  if (room.status !== "finished" || session === null || session.state.status.kind !== "finished") {
    return {
      ok: false,
      code: "not_allowed",
      message: "A rematch is only available after the match ends",
    };
  }
  if (room.rematch.status === "starting" || room.rematch.votes.includes(seat)) {
    return { ok: true, started: room.rematch.status === "starting" };
  }
  const next = rematchViewWithVote(room.rematch, seat);
  const nextRecord = { ...room.record, rematchVotes: [...next.votes] };
  try {
    await rt.store.updateRoom(nextRecord);
  } catch (error) {
    rt.onError(error);
    return { ok: false, code: "storage_error", message: "The rematch vote could not be saved" };
  }
  room.record = nextRecord;
  room.rematch = next;
  rt.broadcastRematch(room);
  rt.broadcastRoom(room);
  if (next.status !== "starting") return { ok: true, started: false };

  const previousMatchId = session.matchId;
  try {
    await startMatch(rt, room, {
      seed: nextRematchSeed(room.seed),
      rematchOf: previousMatchId,
    });
  } catch (error) {
    rt.onError(error);
    const cleared = { ...room.record, rematchVotes: [] };
    try {
      await rt.store.updateRoom(cleared);
      room.record = cleared;
    } catch (rollbackError) {
      rt.onError(rollbackError);
    }
    room.rematch = { status: "idle", votes: [] };
    rt.broadcastRematch(room);
    rt.broadcastRoom(room);
    return { ok: false, code: "storage_error", message: "The rematch could not be started" };
  }
  return { ok: true, started: true };
}

export async function handleRematch(rt: RoomRuntime, connection: RoomConnection): Promise<void> {
  const binding = rt.bindingOf(connection);
  if (binding === undefined) {
    rt.sendError(connection, "not_allowed", "Only players in the match can vote for a rematch");
    return;
  }
  const { room, seat } = binding;
  const session = room.session;
  if (room.status !== "finished" || session === null || session.state.status.kind !== "finished") {
    rt.sendError(connection, "not_allowed", "A rematch is only available after the match ends");
    return;
  }
  const opponentSeat = seat === "p1" ? "p2" : "p1";
  const opponentIsPersona = room.seats[opponentSeat]?.personaId !== undefined;
  if (!opponentIsPersona && room.conns[opponentSeat] === undefined) {
    const cleared = await cancelRematchVotesOnDeparture(rt, room);
    if (cleared) {
      rt.broadcastRematch(room);
      rt.broadcastRoom(room);
    }
    rt.sendError(
      connection,
      "not_allowed",
      "Your opponent is not connected, so a rematch is not available",
    );
    return;
  }
  if (room.rematch.status === "starting" || room.rematch.votes.includes(seat)) return;
  const result = await castRematchVote(rt, room, seat);
  if (!result.ok) rt.sendError(connection, result.code, result.message);
}
