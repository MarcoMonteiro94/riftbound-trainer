"use client";

/**
 * The match table shell: the areas of the board laid out (opponent,
 * battlefields, you, hand, and the panel with chain, decision and turn log),
 * connected to the interactive table. Each area's content comes in its own component later; this one
 * owns the layout, desktop beside and phone stacked. The root exposes the
 * state's `seq` as `data-seq` so E2E runs can tell two states apart.
 */

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { PlayTable } from "@/components/table/PlayTable";
import type { GamePhase, GameState, Seat } from "@/lib/sim/engine";
import { usePendingDecision, useMatchController, useView } from "@/lib/sim/client/react";
import { ASSIGN_COMBAT_DAMAGE } from "@/lib/sim/engine";
import { CombatDamagePanel } from "@/components/table/CombatDamagePanel";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import { ChainPanel } from "@/components/table/ChainPanel";
import { ConcedeControl, MatchLifecycle } from "./match-lifecycle";
import styles from "./match-table.module.css";

const PHASES: Readonly<Record<GamePhase, string>> = {
  awaken: "Awaken",
  beginning: "Beginning",
  channel: "Channel",
  draw: "Draw",
  main: "Main",
  ending: "Ending",
};

/** One line for the header: where the match is. */
export function matchStatus(view: GameState, viewer: Seat): string {
  if (view.status.kind === "finished") return "Game over";
  const { phase, number, turnPlayer } = view.turn;
  if (phase === "mulligan") return "Mulligan";
  if (phase === "ready") return "Ready to start";
  const who = turnPlayer === viewer ? "Your turn" : "Opponent's turn";
  return `Turn ${number} · ${who} · ${PHASES[phase]} phase`;
}

export interface MatchTableProps {
  /** Where the match came from, e.g. "Seed 1" or "Scenario main-phase". */
  readonly sourceLabel: string;
  /** Restart with the same setup (same opening hands). */
  readonly onRematch?: () => void;
  /** Start over with a new seed. */
  readonly onNewGame?: () => void;
}

export function MatchTable({ sourceLabel, onRematch, onNewGame }: MatchTableProps) {
  const { viewer } = useMatchController();
  const [seat, setSeat] = useState<Seat>(viewer);
  const view = useView(seat);
  return (
    <main className={styles.table} data-testid="match-table" data-seq={view.seq}>
      <MatchHeader sourceLabel={sourceLabel} status={matchStatus(view, viewer)} />
      <MatchLifecycle onRematch={onRematch} onNewGame={onNewGame} />
      <div className={styles.body}>
        <div className={styles.field}>
          <PlayTable />
        </div>
        <aside className={styles.panel} aria-label="Match panel" data-area="panel">
          <ChainPanel seat={seat} viewer={viewer} onSeatChange={setSeat} defs={DECK_DEFS} />
          <DecisionSection seat={seat} />
          <PanelSection title="Turn log" grow>
            No events yet.
          </PanelSection>
        </aside>
      </div>
    </main>
  );
}

function MatchHeader({ sourceLabel, status }: { sourceLabel: string; status: string }) {
  return (
    <header className={styles.header}>
      <Link href="/" className={styles.back}>
        <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18">
          <path d="m15 18-6-6 6-6" fill="none" stroke="currentColor" strokeWidth="2" />
        </svg>
        Home
      </Link>
      <h1 className={styles.title}>Practice</h1>
      <p className={styles.status} aria-live="polite">
        {status}
      </p>
      <span className={styles.source}>{sourceLabel}</span>
      <ConcedeControl />
    </header>
  );
}

/** The pending decision: the Combat Damage assignment (#120) has its own panel. */
function DecisionSection({ seat }: { seat: Seat }) {
  const decision = usePendingDecision(seat);
  if (decision?.kind !== ASSIGN_COMBAT_DAMAGE) {
    return <PanelSection title="Decision">No decision pending.</PanelSection>;
  }
  return (
    <section className={styles.panelSection} aria-label="Decision">
      <h2 className={styles.panelTitle}>Decision</h2>
      <CombatDamagePanel seat={seat} defs={DECK_DEFS} />
    </section>
  );
}

function PanelSection({
  title,
  grow,
  children,
}: {
  title: string;
  grow?: boolean;
  children: ReactNode;
}) {
  return (
    <section className={grow ? `${styles.panelSection} ${styles.grow}` : styles.panelSection}>
      <h2 className={styles.panelTitle}>{title}</h2>
      <Empty>{children}</Empty>
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className={styles.empty}>{children}</p>;
}
