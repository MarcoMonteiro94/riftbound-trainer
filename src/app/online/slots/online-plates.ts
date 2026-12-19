"use client";

/**
 * Placas de nome/relógio da mesa online (F7 I6a): formata o deadline de ação
 * (ou de graça de desconexão) em mm:ss e atualiza a cada segundo. Extraído de
 * `online-table.tsx` para a sub-issue I6a evoluir a UI de clocks sem tocar na
 * composição da mesa.
 */

import { useEffect, useState } from "react";
import type { Seat } from "@/lib/sim/engine";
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

export interface OnlineSeatPlatesInput {
  readonly seat: Seat;
  readonly opponentSeat: Seat;
  readonly opponentName: string;
  readonly clocks: MatchClocks;
}

export function useOnlineSeatPlates({
  seat,
  opponentSeat,
  opponentName,
  clocks,
}: OnlineSeatPlatesInput): SeatPlates {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  const clockFor = (who: Seat) =>
    formatClock(clocks.actionDeadlineAt[who], now) ??
    formatClock(clocks.disconnectDeadlineAt[who], now);
  return {
    [seat]: { name: "You", ...(clockFor(seat) === undefined ? {} : { clock: clockFor(seat) }) },
    [opponentSeat]: {
      name: opponentName,
      ...(clockFor(opponentSeat) === undefined ? {} : { clock: clockFor(opponentSeat) }),
    },
  };
}
