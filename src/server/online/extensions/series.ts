/**
 * Extensão da melhor de 3 (#1487): o prazo entre jogos. Vencido, o próximo jogo
 * começa com o deck atual de quem não respondeu. Sem ninguém no assento o jogo
 * não começa (nada de série avançando sozinha depois de um restart); quem
 * voltar ganha um prazo novo.
 */

import { startNextSeriesGame } from "../room-match";
import { SEATS } from "../room-support";
import { extendSeriesDeadline, publishSeries, seriesOf } from "../series";
import type { RoomRuntime } from "../room-runtime";
import type { ActiveRoom, RoomScheduleHandle } from "../room-types";
import type { RoomExtension } from "./types";

/** Wait before trying again when the next game could not be saved. */
const START_RETRY_MS = 10_000;

export function createSeriesExtension(rt: RoomRuntime): RoomExtension {
  const timers = new Map<ActiveRoom, RoomScheduleHandle>();

  const clear = (room: ActiveRoom): void => {
    timers.get(room)?.cancel();
    timers.delete(room);
  };

  const expire = async (room: ActiveRoom): Promise<void> => {
    timers.delete(room);
    if (rt.roomsByCode.get(room.record.code) !== room) return;
    const between = seriesOf(room)?.between;
    if (between === null || between === undefined) return;
    if (rt.now() < between.deadlineAt) {
      arm(room);
      return;
    }
    if (!SEATS.some((seat) => rt.isSeatOccupied(room, seat))) return;
    if (!(await startNextSeriesGame(rt, room))) arm(room, START_RETRY_MS);
  };

  const arm = (room: ActiveRoom, minimumMs = 0): void => {
    clear(room);
    const between = seriesOf(room)?.between;
    if (between === null || between === undefined) return;
    const ms = Math.max(minimumMs, between.deadlineAt - rt.now());
    timers.set(
      room,
      rt.schedule(() => {
        void rt.enqueueRoom(room, () => expire(room)).catch((error: unknown) => rt.onError(error));
      }, ms),
    );
  };

  return {
    name: "series",
    onSeriesChanged(room) {
      arm(room);
    },
    onMatchStarted(room) {
      clear(room);
    },
    onRoomLoaded(room) {
      arm(room);
    },
    onSeatConnected(room) {
      if (timers.has(room) || !seriesOf(room)?.between) return;
      // The deadline passed with nobody here.
      void rt
        .enqueueRoom(room, async () => {
          if (timers.has(room) || rt.roomsByCode.get(room.record.code) !== room) return;
          if (await extendSeriesDeadline(rt, room)) await publishSeries(rt, room);
          else arm(room);
        })
        .catch((error: unknown) => rt.onError(error));
    },
    onRoomDiscarded(room) {
      clear(room);
    },
    onServerStopped() {
      for (const room of [...timers.keys()]) clear(room);
    },
  };
}
