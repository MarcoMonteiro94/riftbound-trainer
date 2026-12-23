"use client";

import type { AutoPass } from "@/lib/sim/client";
import styles from "./auto-pass-timer.module.css";

/**
 * O tempo do Auto resolve dentro do botão (#1296): uma barra que esvazia só com
 * CSS, sem quadros agendados. A `key` por ciclo recomeça a animação do zero;
 * parada (modal ou aba escondida) fica cheia.
 */
export function AutoPassTimer({ autoPass }: { readonly autoPass: AutoPass }) {
  return (
    <span
      key={autoPass.cycle}
      className={styles.timer}
      data-testid="auto-pass-timer"
      data-paused={autoPass.paused ? "true" : undefined}
      style={{ animationDuration: `${autoPass.delayMs}ms` }}
      aria-hidden="true"
    />
  );
}
