"use client";

import { createContext, useContext, type ReactNode } from "react";
import {
  DEFAULT_SEAT_COSMETICS,
  normalizeSeatCosmetics,
  type SeatCosmetics,
} from "@/lib/cosmetics";
import type { Seat } from "@/lib/sim/engine";

export interface TableCosmeticsValue {
  readonly bySeat: Partial<Record<Seat, SeatCosmetics>>;
}

const TableCosmeticsContext = createContext<TableCosmeticsValue>({ bySeat: {} });

export function CosmeticsProvider({
  bySeat,
  children,
}: {
  readonly bySeat: Partial<Record<Seat, SeatCosmetics>>;
  readonly children: ReactNode;
}) {
  return (
    <TableCosmeticsContext.Provider value={{ bySeat }}>{children}</TableCosmeticsContext.Provider>
  );
}

/** Cosméticos validados de um assento (fallback Archive Gold). */
export function useSeatCosmetics(seat: Seat): SeatCosmetics {
  const value = useContext(TableCosmeticsContext);
  return normalizeSeatCosmetics(value.bySeat[seat] ?? DEFAULT_SEAT_COSMETICS);
}
