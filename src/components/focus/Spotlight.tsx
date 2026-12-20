"use client";

/**
 * Cromo visual da Opção B — Spotlight (#988): chip do header, bloco Focus do
 * painel desktop e ícone por estado. O texto e o ícone carregam o significado;
 * a cor só reforça. Motion curto vive no CSS e respeita prefers-reduced-motion.
 */

import { Eye, Flag, Hourglass, Layers, Sparkles, TriangleAlert, Trophy } from "lucide-react";
import type { SpotlightIcon, SpotlightState } from "@/lib/sim/client/online/focus-cues";
import type { ReactNode } from "react";
import styles from "./spotlight.module.css";

export function StateIcon({
  icon,
  size = 15,
}: {
  readonly icon: SpotlightIcon;
  readonly size?: number;
}) {
  const common = { "aria-hidden": true, size, strokeWidth: 1.9 } as const;
  switch (icon) {
    case "turn":
      return <Sparkles {...common} />;
    case "priority":
      return <Layers {...common} />;
    case "focus":
      return <Eye {...common} />;
    case "decision":
      return <TriangleAlert {...common} />;
    case "waiting":
      return <Hourglass {...common} />;
    case "resolving":
      return <Hourglass {...common} />;
    case "victory":
      return <Trophy {...common} />;
    case "defeat":
      return <Flag {...common} />;
  }
}

export interface SpotlightChipProps {
  readonly state: SpotlightState;
  readonly className?: string;
}

/** Chip do header (ícone + título + sub); o texto acessível vive no live region. */
export function SpotlightChip({ state, className }: SpotlightChipProps) {
  return (
    <span
      className={`${styles.chip} ${className ?? ""}`}
      data-testid="spotlight-chip"
      data-status={state.status}
      data-you={state.yours ? "true" : "false"}
      data-icon={state.icon}
      data-actor={state.actor ?? "none"}
      aria-hidden="true"
    >
      <span className={styles.chipIcon}>
        <StateIcon icon={state.icon} size={15} />
      </span>
      <span className={styles.chipCopy}>
        <span className={styles.chipTitle}>{state.title}</span>
        <span className={styles.chipSub}>{state.shortSub}</span>
      </span>
    </span>
  );
}

export interface FocusHeroProps {
  readonly state: SpotlightState;
  readonly className?: string;
  readonly testId?: string;
  readonly roomCode?: string;
  readonly titleTestId?: string;
  readonly detailTestId?: string;
  readonly hintTestId?: string;
  /** Optional trailing control (e.g. the sound settings button on desktop). */
  readonly action?: ReactNode;
}

/** Bloco "Focus" do painel desktop: título grande, detalhe e dica acionável. */
export function FocusHero({
  state,
  className,
  testId,
  roomCode,
  titleTestId,
  detailTestId,
  hintTestId,
  action,
}: FocusHeroProps) {
  const holder = state.actor === null ? "none" : state.yours ? "you" : "opponent";
  return (
    <section
      className={`${styles.hero} ${className ?? ""}`}
      aria-label="Focus"
      data-testid={testId}
      data-room={roomCode}
      data-focus="hero"
      data-status={state.status}
      data-holder={holder}
      data-you={state.yours ? "true" : "false"}
      data-waiting={state.waiting ? "true" : undefined}
      data-chain={state.chainSize > 0 ? "true" : undefined}
      data-showdown={state.showdown ? "true" : undefined}
    >
      <div className={styles.heroHead}>
        <span className={styles.heroIcon}>
          <StateIcon icon={state.icon} size={16} />
        </span>
        <span className={styles.heroKicker}>Focus</span>
        {action === undefined || action === null ? null : (
          <span className={styles.heroAction}>{action}</span>
        )}
      </div>
      <h2 className={styles.heroTitle} data-testid={titleTestId}>
        {state.heroTitle}
      </h2>
      <p className={styles.heroDetail} data-testid={detailTestId}>
        {state.detail}
      </p>
      {state.hint !== null ? (
        <p className={styles.heroHint} data-testid={hintTestId}>
          {state.hint}
        </p>
      ) : null}
    </section>
  );
}
