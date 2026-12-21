/**
 * Handler de `rematch` (F7 I7b): voto dos dois assentos numa partida
 * encerrada. É idempotente por assento e nunca aceita espectador/socket sem
 * assento; com os dois votos inicia uma partida nova na mesma sala, com os
 * mesmos decks e tokens, seed nova e `rematchOf` apontando para a anterior.
 */

import { startMatch } from "../room-match";
import { rematchViewWithVote, nextRematchSeed } from "../extensions/rematch";
import { idleRematch } from "@/lib/sim/online";
import type { ActiveRoom, RoomConnection } from "../room-types";
import type { RoomRuntime } from "../room-runtime";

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
  if (room.conns[opponentSeat] === undefined) {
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

  const next = rematchViewWithVote(room.rematch, seat);
  const nextRecord = { ...room.record, rematchVotes: [...next.votes] };
  try {
    await rt.store.updateRoom(nextRecord);
  } catch (error) {
    rt.onError(error);
    rt.sendError(connection, "storage_error", "The rematch vote could not be saved");
    return;
  }
  room.record = nextRecord;
  room.rematch = next;
  rt.broadcastRematch(room);
  rt.broadcastRoom(room);
  if (next.status !== "starting") return;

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
    rt.sendError(connection, "storage_error", "The rematch could not be started");
  }
}
