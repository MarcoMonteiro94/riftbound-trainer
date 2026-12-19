"use client";

/**
 * Slot I9c (stub): link para assistir à sala (`/online/watch/<code>`) no
 * lobby e no painel da sala. A implementação entra na sub-issue I9c; por
 * enquanto não renderiza.
 */

import type { RoomView } from "@/lib/sim/online";

export interface WatchLinkProps {
  readonly room: RoomView;
  readonly variant?: "lobby" | "panel";
}

export function WatchLink(props: WatchLinkProps): null {
  void props;
  return null;
}
