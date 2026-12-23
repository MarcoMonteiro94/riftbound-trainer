/**
 * O nome de cada assento para quem assiste (#1366, e o replay #1364): um lugar
 * só decide o que entra no lugar de "Player 1"/"Player 2". Sem nome (ou só o
 * rótulo do assento) continua o rótulo; dois nomes iguais ganham o assento ao
 * lado. Cortar nome longo é papel do CSS.
 */

import type { Seat } from "@/lib/sim/engine";

export type SeatNames = Readonly<Record<Seat, string>>;

export type RawSeatNames = Readonly<Partial<Record<Seat, string | null | undefined>>>;

export const DEFAULT_SEAT_NAMES: SeatNames = { p1: "Player 1", p2: "Player 2" };

/** "Player", "Player 1" e "Player 2" são o que o servidor e o replay põem sem nome. */
const PLACEHOLDER = /^player( [12])?$/i;

function realName(name: string | null | undefined): string | undefined {
  const trimmed = name?.trim() ?? "";
  return trimmed === "" || PLACEHOLDER.test(trimmed) ? undefined : trimmed;
}

export function resolveSeatNames(raw: RawSeatNames): SeatNames {
  const p1 = realName(raw.p1);
  const p2 = realName(raw.p2);
  if (p1 !== undefined && p1 === p2) {
    return {
      p1: `${p1} (${DEFAULT_SEAT_NAMES.p1})`,
      p2: `${p2} (${DEFAULT_SEAT_NAMES.p2})`,
    };
  }
  return { p1: p1 ?? DEFAULT_SEAT_NAMES.p1, p2: p2 ?? DEFAULT_SEAT_NAMES.p2 };
}

/**
 * Guarda os nomes já vistos: quem cai não volta a "Player 1". Devolve
 * `previous` quando nada muda.
 */
export function latchSeatNames(previous: RawSeatNames, incoming: RawSeatNames): RawSeatNames {
  const p1 = realName(incoming.p1) ?? previous.p1;
  const p2 = realName(incoming.p2) ?? previous.p2;
  return p1 === previous.p1 && p2 === previous.p2 ? previous : { p1, p2 };
}
