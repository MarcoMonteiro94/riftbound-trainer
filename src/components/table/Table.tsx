"use client";

import type { CSSProperties, ReactNode } from "react";
import type { TableView } from "@/lib/sim/client";
import type { Seat } from "@/lib/sim/engine";
import { Battlefield } from "./Battlefield";
import { PlayerArea } from "./PlayerArea";
import { PlayerPlate } from "./PlayerPlate";
import { ScoreTrack } from "./ScoreTrack";
import { CosmeticsProvider } from "./cosmetics-context";
import { DEFAULT_SEAT_COSMETICS } from "@/lib/cosmetics";
import { boardTextScaleFactor } from "./board-text-scale";
import { useBoardTextScale } from "./use-board-text-scale";
import type { MainButtonPosition } from "./main-button-position";
import positionStyles from "./main-action-positions.module.css";
import styles from "./table.module.css";

/** The whole table as one seat sees it, read-only. */
export function Table({
  table,
  turnAction,
  mainActionBand,
  mainActionOverlay,
  battlefieldAction,
  mainButtonPosition,
  centerMainAction = false,
  spectator = false,
  activeSeat,
  taskYou,
  taskOpponent,
}: {
  readonly table: TableView;
  readonly turnAction?: ReactNode;
  /** Center layout (#1294): the band between the battlefields and the player's zone. */
  readonly mainActionBand?: ReactNode;
  /** #1295: beside-the-hand / phone Center layer over the table. */
  readonly mainActionOverlay?: ReactNode;
  /** #1295: click-the-table hotspot and pill, placed inside the battlefields host. */
  readonly battlefieldAction?: ReactNode;
  /** #1294, #1295: the resolved main button position for this device. */
  readonly mainButtonPosition?: MainButtonPosition;
  readonly centerMainAction?: boolean;
  /** Spectator board (#929): neutral "Player 1"/"Player 2" labels and no hands. */
  readonly spectator?: boolean;
  /**
   * Spotlight (#988): which seat owns the current focus/priority/decision/turn.
   * Undefined keeps the turn player (static boards); null means nobody (resolving).
   */
  readonly activeSeat?: Seat | null;
  readonly taskYou?: string;
  readonly taskOpponent?: string;
}) {
  // #990: the board text size is a per-browser preference; the spectator board
  // reads the same stored value without showing controls.
  const textScale = useBoardTextScale();
  const activeFor = (seat: Seat): boolean =>
    activeSeat === undefined ? table.turnPlayer === seat : activeSeat === seat;
  const activeOpponent = activeFor(table.opponent.seat);
  const activeYou = activeFor(table.you.seat);
  const position = mainButtonPosition ?? (centerMainAction ? "center" : "classic");
  return (
    <CosmeticsProvider
      bySeat={{
        [table.you.seat]: table.you.cosmetics ?? DEFAULT_SEAT_COSMETICS,
        [table.opponent.seat]: table.opponent.cosmetics ?? DEFAULT_SEAT_COSMETICS,
      }}
    >
      <div className={styles.board}>
        <div
          className={styles.table}
          data-testid="table"
          data-viewer={table.viewer}
          data-main-button={position}
          lang="en"
          style={{ "--board-text-scale": boardTextScaleFactor(textScale) } as CSSProperties}
        >
          <PlayerArea
            player={table.opponent}
            spectator={spectator}
            active={activeOpponent}
            task={taskOpponent}
          />
          <ScoreTrack
            side="opponent"
            seat={table.opponent.seat}
            points={table.opponent.points}
            max={table.victoryScore}
            className={`${styles.scoreTrack} ${styles.scoreTrackOpponent}`}
            spectator={spectator}
          />
          <PlayerPlate
            player={table.opponent}
            active={activeOpponent}
            task={taskOpponent}
            className={`${styles.plateSlot} ${styles.plateOpponent}`}
            spectator={spectator}
          />
          <section
            data-area="battlefields"
            data-bf-count={table.battlefields.length}
            aria-label="Battlefields"
            className={`${styles.battlefields} ${positionStyles.battlefieldsHost}`}
            data-table-action={battlefieldAction === undefined ? undefined : "true"}
          >
            {battlefieldAction}
            {table.battlefields.map((battlefield) => (
              <Battlefield
                key={battlefield.id}
                battlefield={battlefield}
                viewer={table.viewer}
                spectator={spectator}
              />
            ))}
          </section>
          {mainActionBand === undefined ? null : (
            <div className={styles.mainActionBandSlot} data-area="main-action-band">
              {mainActionBand}
            </div>
          )}
          <ScoreTrack
            side="you"
            seat={table.you.seat}
            points={table.you.points}
            max={table.victoryScore}
            className={`${styles.scoreTrack} ${styles.scoreTrackYou}`}
            spectator={spectator}
          />
          <PlayerPlate
            player={table.you}
            active={activeYou}
            task={taskYou}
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
          <PlayerArea player={table.you} spectator={spectator} active={activeYou} task={taskYou} />
          {mainActionOverlay === undefined ? null : (
            <div className={positionStyles.layer} data-area="main-action-layer">
              {mainActionOverlay}
            </div>
          )}
        </div>
      </div>
    </CosmeticsProvider>
  );
}
