"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { Seat } from "@/lib/sim/engine";

/** What a seat's plate shows: the player's or bot's name and, when the match has one, a clock. */
export interface SeatPlate {
  readonly name: string;
  /** Time left, already formatted ("6:20"); no clock without it. */
  readonly clock?: string;
  /** Games won in a best of 3 (#1488); no marks without it. */
  readonly wins?: number;
}

export type SeatPlates = Partial<Record<Seat, SeatPlate>>;

const PlayerNamesContext = createContext<SeatPlates>({});

/** The names (and clocks) of the seats, for the player plates of the table. */
export function PlayerNamesProvider({
  plates,
  children,
}: {
  readonly plates: SeatPlates;
  readonly children: ReactNode;
}) {
  return <PlayerNamesContext.Provider value={plates}>{children}</PlayerNamesContext.Provider>;
}

export function useSeatPlate(seat: Seat): SeatPlate | undefined {
  return useContext(PlayerNamesContext)[seat];
}

/** "Ana's", e "Your" quando o nome do assento é "You" (replay de treino, #1424). */
export function seatPossessive(name: string): string {
  return name === "You" ? "Your" : `${name}'s`;
}
