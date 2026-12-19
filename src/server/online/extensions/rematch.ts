/**
 * Extensão I7b: rematch com voto dos dois assentos. Os helpers puros montam o
 * novo estado de votos e a seed nova; a extensão limpa os votos persistidos
 * quando uma partida nova começa (o `startMatch` já zera o estado em memória).
 */

import { randomBytes } from "node:crypto";
import type { Seat } from "@/lib/sim/engine";
import type { RematchView } from "@/lib/sim/online";
import type { RoomRuntime } from "../room-runtime";
import type { ActiveRoom } from "../room-types";
import type { RoomExtension } from "./types";

/** Adds one seat's vote once; a duplicate seat keeps the view unchanged. */
export function rematchViewWithVote(view: RematchView, seat: Seat): RematchView {
  if (view.votes.includes(seat)) return view;
  const votes = [...view.votes, seat];
  return { status: votes.length >= 2 ? "starting" : "waiting", votes };
}

/** Draws a fresh seed for the rematch, never reusing the previous one. */
export function nextRematchSeed(current: number | undefined): number {
  let seed = randomBytes(4).readUInt32BE(0);
  if (current !== undefined && seed === current) seed = (seed + 1) % 0x1_0000_0000;
  return seed;
}

export function createRematchExtension(rt: RoomRuntime): RoomExtension {
  return {
    name: "rematch",
    async onMatchStarted(room: ActiveRoom) {
      room.rematch = { status: "idle", votes: [] };
      if (room.record.rematchVotes.length === 0) return;
      const cleared = { ...room.record, rematchVotes: [] };
      try {
        await rt.store.updateRoom(cleared);
        room.record = cleared;
      } catch (error) {
        rt.onError(error);
      }
    },
  };
}
