/**
 * Extensão da melhor de 3 (#1487): o prazo entre jogos. Vencido, o próximo jogo
 * começa com o deck atual de quem não respondeu. Sem ninguém no assento o jogo
 * não começa (nada de série avançando sozinha depois de um restart); quem
 * voltar ganha um prazo novo. Quem está pronto não espera mais de 30 s por
 * quem saiu.
 */

import { startNextSeriesGame } from "../room-match";
import { SEATS } from "../room-support";
import { betweenDeadline } from "@/lib/sim/online";
import { extendSeriesDeadline, publishSeries, seriesOf, syncSeriesHurry } from "../series";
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
    if (rt.now() < betweenDeadline(between)) {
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
    const ms = Math.max(minimumMs, betweenDeadline(between) - rt.now());
    timers.set(
      room,
      rt.schedule(() => {
        void rt.enqueueRoom(room, () => expire(room)).catch((error: unknown) => rt.onError(error));
      }, ms),
    );
  };

  /** A seat came or went between games. */
  const onPresence = (room: ActiveRoom): void => {
    if (!seriesOf(room)?.between) return;
    void rt
      .enqueueRoom(room, async () => {
        if (rt.roomsByCode.get(room.record.code) !== room || !seriesOf(room)?.between) return;
        // Without a timer, the deadline passed with nobody here.
        const late = !timers.has(room) && (await extendSeriesDeadline(rt, room));
        const hurried = await syncSeriesHurry(rt, room);
        if (late || hurried) await publishSeries(rt, room);
        else if (!timers.has(room)) arm(room);
      })
      .catch((error: unknown) => rt.onError(error));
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
    onSeatConnected: onPresence,
    onSeatDisconnected: onPresence,
    onRoomDiscarded(room) {
      clear(room);
    },
    onServerStopped() {
      for (const room of [...timers.keys()]) clear(room);
    },
  };
}
