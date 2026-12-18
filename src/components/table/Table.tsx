import type { ReactNode } from "react";
import type { TableView } from "@/lib/sim/client";
import { Battlefield } from "./Battlefield";
import { PlayerArea } from "./PlayerArea";
import { PlayerPlate } from "./PlayerPlate";
import { ScoreTrack } from "./ScoreTrack";
import styles from "./table.module.css";

/** The whole table as one seat sees it, read-only. */
export function Table({
  table,
  turnAction,
}: {
  readonly table: TableView;
  readonly turnAction?: ReactNode;
}) {
  return (
    <div className={styles.board}>
      <div className={styles.table} data-testid="table" data-viewer={table.viewer} lang="en">
        <PlayerArea player={table.opponent} />
        <ScoreTrack
          side="opponent"
          points={table.opponent.points}
          max={table.victoryScore}
          className={`${styles.scoreTrack} ${styles.scoreTrackOpponent}`}
        />
        <PlayerPlate
          player={table.opponent}
          active={table.turnPlayer === table.opponent.seat}
          className={`${styles.plateSlot} ${styles.plateOpponent}`}
        />
        <section
          data-area="battlefields"
          data-bf-count={table.battlefields.length}
          aria-label="Battlefields"
          className={styles.battlefields}
        >
          {table.battlefields.map((battlefield) => (
            <Battlefield key={battlefield.id} battlefield={battlefield} viewer={table.viewer} />
          ))}
        </section>
        <ScoreTrack
          side="you"
          points={table.you.points}
          max={table.victoryScore}
          className={`${styles.scoreTrack} ${styles.scoreTrackYou}`}
        />
        <PlayerPlate
          player={table.you}
          active={table.turnPlayer === table.you.seat}
          className={`${styles.plateSlot} ${styles.plateYou}`}
        />
        <div className={styles.actionRow}>
          {turnAction ? (
            <div className={styles.turnActions} data-area="turn-actions">
              {turnAction}
            </div>
          ) : null}
          <div className={styles.chainSlot} data-chain-slot aria-hidden="true" />
        </div>
        <PlayerArea player={table.you} />
      </div>
    </div>
  );
}
