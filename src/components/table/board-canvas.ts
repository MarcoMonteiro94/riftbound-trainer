/**
 * #642: on a desktop the board is drawn like a canvas. It is laid out at one
 * logical size (the field beside a native 248px rail at 1440x900) and scaled
 * whole to the room it has: smaller on a laptop, larger on a big screen. The
 * side panel keeps its native size.
 *
 * The scale is the largest that keeps the logical size inside the field on both
 * axes; the board then takes the whole field, so the axis with room to spare
 * gets a longer logical length instead of an empty band.
 */
export const BOARD_LOGICAL_WIDTH = 1178;
export const BOARD_LOGICAL_HEIGHT = 890;

/** The desktop layout, where the board sits beside the rail (match-table.module.css). */
export const BOARD_CANVAS_MEDIA = "(min-width: 900px) and (min-height: 501px)";

export interface BoardCanvas {
  /** The transform scale, 1 at 1440x900. */
  readonly scale: number;
  /** The logical size the board is laid out at, in CSS pixels before the scale. */
  readonly width: number;
  readonly height: number;
}

export function boardCanvas(fieldWidth: number, fieldHeight: number): BoardCanvas | null {
  if (!(fieldWidth > 0) || !(fieldHeight > 0)) return null;
  const scale = Math.min(fieldWidth / BOARD_LOGICAL_WIDTH, fieldHeight / BOARD_LOGICAL_HEIGHT);
  return { scale, width: fieldWidth / scale, height: fieldHeight / scale };
}
