"use client";

/** Link do replay no resultado online (#1425); a tela do replay trata o aviso próprio. */

import Link from "next/link";
import { Play } from "lucide-react";
import styles from "../../practice/match-lifecycle.module.css";

export interface OnlineResultReplayProps {
  readonly href?: string;
}

export function OnlineResultReplay({ href }: OnlineResultReplayProps) {
  if (href === undefined) return null;
  return (
    <Link
      href={href}
      className={`${styles.secondary} ${styles.watchReplay}`}
      data-testid="online-watch-replay"
    >
      <Play aria-hidden="true" size={16} />
      Watch replay
    </Link>
  );
}
