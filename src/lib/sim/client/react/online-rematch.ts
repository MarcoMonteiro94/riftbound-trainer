"use client";

/** Rematch vote state of the room (F7 I7b). */

import { useCallback } from "react";
import type { RematchView } from "@/lib/sim/online";
import { useRemoteRead } from "./online-remote-read";

const EMPTY_REMATCH: RematchView = { status: "idle", votes: [] };

export function useRematch(): RematchView {
  return useRemoteRead(
    useCallback((remote) => remote.getRematch(), []),
    EMPTY_REMATCH,
  );
}
