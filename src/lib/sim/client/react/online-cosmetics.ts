"use client";

/** Cosméticos (playmat/cardback por assento) e alt art visível do snapshot online. */

import { useCallback } from "react";
import type { AltArtMap, MatchCosmetics } from "@/lib/sim/online";
import { DEFAULT_MATCH_COSMETICS, EMPTY_ALT_ART } from "../table-decor";
import { useRemoteRead } from "./online-remote-read";

export function useMatchCosmetics(): MatchCosmetics {
  return useRemoteRead(
    useCallback((remote) => remote.getCosmetics(), []),
    DEFAULT_MATCH_COSMETICS,
  );
}

export function useMatchAltArt(): AltArtMap {
  return useRemoteRead(
    useCallback((remote) => remote.getAltArt(), []),
    EMPTY_ALT_ART,
  );
}
