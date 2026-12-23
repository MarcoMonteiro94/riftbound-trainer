"use client";

import { useState, type CSSProperties } from "react";
import styles from "./score-track.module.css";
import { spectatorSeatName } from "@/lib/sim/client";
import type { Seat } from "@/lib/sim/engine";
import { useOpponentName } from "./opponent-name";
import { useSeatPlate } from "./player-names";

/** Geometry in node units: a node is 1×1. */
const COLUMN_GAP = 0.34; // gap between the two zig-zag columns
const STEP = 0.7; // vertical step from one node to the next
const ROW_GAP = 0.14; // gap between nodes on the horizontal (portrait) track

type Point = { readonly x: number; readonly y: number };

/** Top-left of node `index` on the vertical zig-zag. The local track runs bottom-up
 *  (0 bottom-left, the Victory Score on top); the opponent's is the same track
 *  turned 180°, so its 0 sits top-right. */
function zigzag(index: number, max: number, side: "you" | "opponent"): Point {
  const column = side === "you" ? index % 2 : 1 - (index % 2);
  const row = side === "you" ? max - index : index;
  return { x: column * (1 + COLUMN_GAP), y: row * STEP };
}

/** Top-left of node `index` on the horizontal track (portrait phone): 0 on the left. */
function row(index: number): Point {
  return { x: index * (1 + ROW_GAP), y: 0 };
}

function polyline(points: readonly Point[]): string {
  return points.map((point) => `${point.x + 0.5},${point.y + 0.5}`).join(" ");
}

function Line({
  shape,
  nodes,
  points,
  max,
  width,
  height,
}: {
  readonly shape: "zigzag" | "row";
  readonly nodes: readonly Point[];
  readonly points: number;
  readonly max: number;
  readonly width: number;
  readonly height: number;
}) {
  const path = polyline(nodes);
  return (
    <svg
      className={styles.line}
      data-shape={shape}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <polyline className={styles.lineRest} points={path} pathLength={max} />
      <polyline
        className={styles.lineReached}
        points={path}
        pathLength={max}
        data-testid="score-line"
        data-reached={points}
        style={{ strokeDasharray: `${points} ${max + 1}` }}
      />
    </svg>
  );
}

/** One player's 0..Victory Score track in the table margin, with the line from 0 to
 *  the current score drawn in the player's colour. */
export function ScoreTrack({
  side,
  points,
  max,
  className,
  spectator = false,
  seat,
}: {
  readonly side: "you" | "opponent";
  readonly points: number;
  readonly max: number;
  readonly className?: string;
  readonly spectator?: boolean;
  /** O assento desta trilha; sem ele, o de baixo é p1 (replay de quem jogou de p2, #1424). */
  readonly seat?: Seat;
}) {
  const opponentName = useOpponentName();
  const spectatorSeat = seat ?? (side === "you" ? "p1" : "p2");
  const spectatorName = useSeatPlate(spectatorSeat)?.name ?? spectatorSeatName(spectatorSeat);
  const score = Math.max(0, Math.min(points, max));
  // The ring marks a change of score, not the first paint of the board.
  const [firstScore] = useState(score);
  const indices = Array.from({ length: max + 1 }, (_, index) => index);
  const zig = indices.map((index) => zigzag(index, max, side));
  const flat = indices.map(row);
  const zigWidth = 2 + COLUMN_GAP;
  const zigHeight = 1 + max * STEP;
  const rowWidth = max + 1 + max * ROW_GAP;
  const geometry = {
    "--zig-w": zigWidth,
    "--zig-h": zigHeight,
    "--row-w": rowWidth,
  } as CSSProperties;
  return (
    <aside
      className={`${styles.track} ${side === "you" ? styles.you : styles.opponent} ${className ?? ""}`}
      style={geometry}
      role="img"
      aria-label={
        spectator
          ? `${spectatorName} score track: ${points} of ${max}`
          : `${side === "you" ? "Your" : opponentName} score track: ${points} of ${max}`
      }
      data-testid={`score-track-${side}`}
      data-side={side}
      data-points={score}
    >
      <Line
        shape="zigzag"
        nodes={zig}
        points={score}
        max={max}
        width={zigWidth}
        height={zigHeight}
      />
      <Line shape="row" nodes={flat} points={score} max={max} width={rowWidth} height={1} />
      <ol className={styles.nodes} aria-hidden="true">
        {indices.map((index) => {
          const state = index === score ? "now" : index < score ? "past" : "ahead";
          const position = {
            "--zx": zig[index]!.x,
            "--zy": zig[index]!.y,
            "--rx": flat[index]!.x,
          } as CSSProperties;
          return (
            <li
              key={index}
              className={styles.node}
              style={position}
              data-node={index}
              data-state={state}
            >
              {state === "now" && score !== firstScore ? (
                <span key={score} className={styles.pulse} />
              ) : null}
              <span className={styles.value}>{index}</span>
            </li>
          );
        })}
      </ol>
    </aside>
  );
}
