"use client";

/**
 * The match table shell: the areas of the board laid out (opponent,
 * battlefields, you, hand, and the panel with chain, decision and turn log),
 * still empty. Each area's content comes in its own component later; this one
 * owns the layout, desktop beside and phone stacked. The root exposes the
 * state's `seq` as `data-seq` so E2E runs can tell two states apart.
 */

import Link from "next/link";
import { useState, type ReactNode } from "react";
import type { GamePhase, GameState, Seat } from "@/lib/sim/engine";
import { useMatchController, useView } from "@/lib/sim/client/react";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import { ChainPanel } from "@/components/table/ChainPanel";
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
}

export function MatchTable({ sourceLabel }: MatchTableProps) {
  const { viewer } = useMatchController();
  const [seat, setSeat] = useState<Seat>(viewer);
  const view = useView(seat);
  return (
    <main className={styles.table} data-testid="match-table" data-seq={view.seq}>
      <MatchHeader sourceLabel={sourceLabel} status={matchStatus(view, viewer)} />
      <div className={styles.body}>
        <div className={styles.field}>
          <section className={styles.side} aria-label="Opponent" data-area="opponent">
            <Zone label="Opponent · Base" grow empty="No units" />
            <Zone label="Runes" empty="No runes" />
          </section>
          <section
            className={styles.battlefields}
            aria-label="Battlefields"
            data-area="battlefields"
          >
            {view.battlefields.map((battlefield, index) => (
              <div key={battlefield.card} className={styles.battlefield} data-area="battlefield">
                <h2 className={styles.battlefieldName}>Battlefield {index + 1}</h2>
                <Empty>No units</Empty>
              </div>
            ))}
          </section>
          <section className={styles.side} aria-label="You" data-area="you">
            <Zone label="Your Base" grow empty="No units" />
            <Zone label="Runes" empty="No runes" />
          </section>
          <section className={`${styles.zone} ${styles.hand}`} aria-label="Hand" data-area="hand">
            <h2 className={styles.label}>Hand</h2>
            <Empty>No cards</Empty>
          </section>
        </div>
        <aside className={styles.panel} aria-label="Match panel" data-area="panel">
          <ChainPanel seat={seat} viewer={viewer} onSeatChange={setSeat} defs={DECK_DEFS} />
          <PanelSection title="Decision">No decision pending.</PanelSection>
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
    </header>
  );
}

function Zone({ label, empty, grow }: { label: string; empty: string; grow?: boolean }) {
  return (
    <div className={grow ? `${styles.zone} ${styles.grow}` : styles.zone}>
      <h2 className={styles.label}>{label}</h2>
      <Empty>{empty}</Empty>
    </div>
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
