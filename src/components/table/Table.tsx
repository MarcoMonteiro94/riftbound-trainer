"use client";

import type { CSSProperties, ReactNode } from "react";
import type { TableView } from "@/lib/sim/client";
import { Battlefield } from "./Battlefield";
import { PlayerArea } from "./PlayerArea";
import { PlayerPlate } from "./PlayerPlate";
import { ScoreTrack } from "./ScoreTrack";
import { boardTextScaleFactor } from "./board-text-scale";
import { useBoardTextScale } from "./use-board-text-scale";
import styles from "./table.module.css";

/** The whole table as one seat sees it, read-only. */
export function Table({
  table,
  turnAction,
  spectator = false,
}: {
  readonly table: TableView;
  readonly turnAction?: ReactNode;
  /** Spectator board (#929): neutral "Player 1"/"Player 2" labels and no hands. */
  readonly spectator?: boolean;
}) {
  // #990: the board text size is a per-browser preference; the spectator board
  // reads the same stored value without showing controls.
  const textScale = useBoardTextScale();
  return (
    <div className={styles.board}>
      <div
        className={styles.table}
        data-testid="table"
        data-viewer={table.viewer}
        lang="en"
        style={{ "--board-text-scale": boardTextScaleFactor(textScale) } as CSSProperties}
      >
        <PlayerArea player={table.opponent} spectator={spectator} />
        <ScoreTrack
          side="opponent"
          points={table.opponent.points}
          max={table.victoryScore}
          className={`${styles.scoreTrack} ${styles.scoreTrackOpponent}`}
          spectator={spectator}
        />
        <PlayerPlate
          player={table.opponent}
          active={table.turnPlayer === table.opponent.seat}
          className={`${styles.plateSlot} ${styles.plateOpponent}`}
          spectator={spectator}
        />
        <section
          data-area="battlefields"
          data-bf-count={table.battlefields.length}
          aria-label="Battlefields"
          className={styles.battlefields}
        >
          {table.battlefields.map((battlefield) => (
            <Battlefield
              key={battlefield.id}
              battlefield={battlefield}
              viewer={table.viewer}
              spectator={spectator}
            />
          ))}
        </section>
        <ScoreTrack
          side="you"
          points={table.you.points}
          max={table.victoryScore}
          className={`${styles.scoreTrack} ${styles.scoreTrackYou}`}
          spectator={spectator}
        />
        <PlayerPlate
          player={table.you}
          active={table.turnPlayer === table.you.seat}
          className={`${styles.plateSlot} ${styles.plateYou}`}
          spectator={spectator}
        />
        <div className={styles.actionRow}>
          {turnAction ? (
            <div className={styles.turnActions} data-area="turn-actions">
              {turnAction}
            </div>
          ) : null}
          <div className={styles.chainSlot} data-chain-slot aria-hidden="true" />
        </div>
        <PlayerArea player={table.you} spectator={spectator} />
      </div>
    </div>
  );
}
