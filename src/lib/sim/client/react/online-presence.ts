"use client";

/** Connected seats and spectator count from the snapshot (F7 I6b/I9). */

import { useCallback } from "react";
import type { PresenceView } from "@/lib/sim/online";
import { useRemoteRead } from "./online-remote-read";

const EMPTY_PRESENCE: PresenceView = {
  seats: {
    p1: { connected: false, name: "Player 1" },
    p2: { connected: false, name: "Player 2" },
  },
  spectators: 0,
};

export function usePresence(): PresenceView {
  return useRemoteRead(
    useCallback((remote) => remote.getPresence(), []),
    EMPTY_PRESENCE,
  );
}
