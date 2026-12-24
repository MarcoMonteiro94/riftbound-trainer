/**
 * Extensão I6b: carência de desconexão e `concede` automático do assento
 * ausente (F7 D6, seção 9 de docs/online-architecture.md).
 *
 * Queda de um assento numa partida em curso marca `connected: false` (o
 * `RoomRuntime` já deriva isso de `conns`), expõe `disconnectDeadlineAt` no
 * `MatchClocks` e agenda a carência. Retomar dentro da carência cancela o
 * timer; expirar aplica um intent `concede` normal do assento ausente pelo
 * caminho autoritativo (`applyIntentEnvelope`), nunca mutando o estado direto.
 */

import type { Seat } from "@/lib/sim/engine";
import { applyIntentEnvelope } from "../room-match";
import { SEATS } from "../room-support";
import type { RoomRuntime } from "../room-runtime";
import type { ActiveRoom, RoomScheduleHandle } from "../room-types";
import type { RoomExtension } from "./types";

interface PendingGrace {
  readonly deadline: number;
  readonly handle: RoomScheduleHandle;
}

export function createDisconnectGraceExtension(rt: RoomRuntime): RoomExtension {
  const pending = new Map<ActiveRoom, Map<Seat, PendingGrace>>();

  const removeSeat = (room: ActiveRoom, seat: Seat): PendingGrace | undefined => {
    const seats = pending.get(room);
    const entry = seats?.get(seat);
    if (entry === undefined) return undefined;
    seats!.delete(seat);
    if (seats!.size === 0) pending.delete(room);
    entry.handle.cancel();
    return entry;
  };

  const clearRoom = (room: ActiveRoom): void => {
    const seats = pending.get(room);
    if (seats === undefined) return;
    pending.delete(room);
    for (const entry of seats.values()) entry.handle.cancel();
  };

  const expire = async (room: ActiveRoom, seat: Seat, entry: PendingGrace): Promise<void> => {
    if (pending.get(room)?.get(seat) !== entry) return;
    removeSeat(room, seat);
    if (room.conns[seat] !== undefined) return;
    // Ninguém presente para vencer: com os dois assentos ausentes o resultado
    // não pode ser decidido pelo timer (espectador não conta como presença;
    // persona em partida conta, #1360).
    if (!SEATS.some((other) => rt.isSeatOccupied(room, other))) return;
    const session = room.session;
    if (session === null || room.status !== "playing") return;
    if (session.state.status.kind === "finished") return;
    const seq = session.seq;
    await applyIntentEnvelope(rt, room, seat, {
      intentId: `grace-${seat}-${seq}`,
      expectedSeq: seq,
      intent: { type: "concede", seat },
    });
  };

  const armGrace = (room: ActiveRoom, seat: Seat): void => {
    // A persona seat has no socket by design; it never "disconnects".
    if (room.seats[seat]?.personaId !== undefined) return;
    const session = room.session;
    if (session === null || room.status !== "playing") return;
    if (session.state.status.kind === "finished") return;
    if (room.seats[seat] === undefined) return;
    if (room.conns[seat] !== undefined) return;
    if (!SEATS.some((other) => rt.isSeatOccupied(room, other))) return;
    if (pending.get(room)?.get(seat) !== undefined) return;
    const ms = Math.max(0, rt.disconnectGraceMs);
    const deadline = rt.now() + ms;
    let scheduled: RoomScheduleHandle | null = null;
    const entry: PendingGrace = {
      deadline,
      handle: {
        cancel() {
          scheduled?.cancel();
        },
      },
    };
    let seats = pending.get(room);
    if (seats === undefined) {
      seats = new Map();
      pending.set(room, seats);
    }
    seats.set(seat, entry);
    scheduled = rt.schedule(() => {
      void rt
        .enqueueRoom(room, async () => {
          await expire(room, seat, entry);
        })
        .catch((error: unknown) => rt.onError(error));
    }, ms);
  };

  return {
    name: "disconnect-grace",
    onMatchStarted(room) {
      clearRoom(room);
      // The next game of a series starts on its own: whoever is away is in grace.
      if ((room.record.series?.state?.games.length ?? 0) > 1) {
        for (const seat of SEATS) armGrace(room, seat);
      }
    },
    onMatchFinished(room) {
      clearRoom(room);
    },
    onRoomDiscarded(room) {
      clearRoom(room);
    },
    onStateCommitted(room, info) {
      if (info.finished) clearRoom(room);
    },
    onSeatConnected(room, seat) {
      removeSeat(room, seat);
      // Após um restart a sala reidratada começa sem conexões: o primeiro
      // assento que volta arma a graça dos assentos ainda ausentes. Inclui o
      // próprio, se o socket caiu enquanto a partida começava (#1360).
      for (const other of SEATS) armGrace(room, other);
    },
    onRoomLoaded(room) {
      // Contra persona há quem vencer mesmo que a pessoa nunca volte (#1360).
      for (const seat of SEATS) armGrace(room, seat);
    },
    onSeatDisconnected(room, seat) {
      removeSeat(room, seat);
      if (SEATS.some((other) => rt.isSeatOccupied(room, other))) armGrace(room, seat);
      else clearRoom(room);
    },
    clocks(room) {
      const seats = pending.get(room);
      if (seats === undefined) return undefined;
      const disconnectDeadlineAt: Partial<Record<Seat, number>> = {};
      for (const [seat, entry] of seats) {
        if (room.conns[seat] === undefined) disconnectDeadlineAt[seat] = entry.deadline;
      }
      if (Object.keys(disconnectDeadlineAt).length === 0) return undefined;
      return { actionDeadlineAt: {}, disconnectDeadlineAt };
    },
  };
}
