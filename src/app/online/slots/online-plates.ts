"use client";

/**
 * Placas de nome/relógio da mesa online (F7 I6a): formata o deadline de ação
 * (ou de graça de desconexão) em mm:ss e atualiza a cada segundo. Extraído de
 * `online-table.tsx` para a sub-issue I6a evoluir a UI de clocks sem tocar na
 * composição da mesa.
 */

import { useEffect, useState } from "react";
import type { Seat } from "@/lib/sim/engine";
import type { SeatNames } from "@/lib/sim/client/seat-names";
import type { MatchClocks } from "@/lib/sim/online";
import type { SeatPlates } from "@/components/table/player-names";

export function formatClock(deadline: number | undefined, now: number): string | undefined {
  if (deadline === undefined) return undefined;
  const remaining = Math.max(0, deadline - now);
  const totalSeconds = Math.ceil(remaining / 1_000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function useClockNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function clockTexts(clocks: MatchClocks, now: number): Record<Seat, string | undefined> {
  const clockFor = (who: Seat) =>
    formatClock(clocks.actionDeadlineAt[who], now) ??
    formatClock(clocks.disconnectDeadlineAt[who], now);
  return { p1: clockFor("p1"), p2: clockFor("p2") };
}

export interface OnlineSeatPlatesInput {
  readonly seat: Seat;
  readonly opponentSeat: Seat;
  readonly opponentName: string;
  readonly clocks: MatchClocks;
  /** Games won in a best of 3 (#1488). */
  readonly wins?: { readonly you: number; readonly opponent: number };
}

export function useOnlineSeatPlates({
  seat,
  opponentSeat,
  opponentName,
  clocks,
  wins,
}: OnlineSeatPlatesInput): SeatPlates {
  const clocksBySeat = clockTexts(clocks, useClockNow());
  const youClock = clocksBySeat[seat];
  const opponentClock = clocksBySeat[opponentSeat];
  return {
    [seat]: {
      name: "You",
      ...(youClock === undefined ? {} : { clock: youClock }),
      ...(wins === undefined ? {} : { wins: wins.you }),
    },
    [opponentSeat]: {
      name: opponentName,
      ...(opponentClock === undefined ? {} : { clock: opponentClock }),
      ...(wins === undefined ? {} : { wins: wins.opponent }),
    },
  };
}

/** Seat plates (player name + clock) for the read-only spectator board. */
export function useSpectatorSeatPlates(clocks: MatchClocks, names: SeatNames): SeatPlates {
  const clocksBySeat = clockTexts(clocks, useClockNow());
  const plate = (seat: Seat) => {
    const clock = clocksBySeat[seat];
    return { name: names[seat], ...(clock === undefined ? {} : { clock }) };
  };
  return { p1: plate("p1"), p2: plate("p2") };
}
