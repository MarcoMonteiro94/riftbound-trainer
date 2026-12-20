/**
 * Defaults estáveis dos cosméticos para a mesa (F8 #1019): reutilizados pelos
 * controllers online, pela prática e pelo espectador.
 */

import { DEFAULT_SEAT_COSMETICS, type SeatCosmetics } from "@/lib/cosmetics";
import type { AltArtMap, MatchCosmetics } from "@/lib/sim/online";

export const DEFAULT_MATCH_COSMETICS: MatchCosmetics = Object.freeze({
  p1: DEFAULT_SEAT_COSMETICS,
  p2: DEFAULT_SEAT_COSMETICS,
});

export const EMPTY_ALT_ART: AltArtMap = Object.freeze({ p1: {}, p2: {} });

export interface TableDecor {
  readonly cosmetics?: Partial<Record<"p1" | "p2", SeatCosmetics>>;
  readonly cardArts?: Partial<Record<"p1" | "p2", Readonly<Record<string, string>>>>;
}
