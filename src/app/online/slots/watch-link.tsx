"use client";

/**
 * Slot I9c: link para assistir à sala (`/online/watch/<code>`) no lobby, no
 * painel da sala e no resultado. Sem token/assento: só o código da sala.
 */

import Link from "next/link";
import type { RoomView } from "@/lib/sim/online";
import styles from "../online.module.css";

export interface WatchLinkProps {
  readonly room: RoomView;
  readonly variant?: "lobby" | "panel" | "result";
}

export function WatchLink({ room, variant = "lobby" }: WatchLinkProps) {
  if (!room.canSpectate) return null;
  return (
    <Link
      href={`/online/watch/${room.code}`}
      className={styles.secondary}
      data-testid={`watch-link-${variant}`}
    >
      Watch room
    </Link>
  );
}
