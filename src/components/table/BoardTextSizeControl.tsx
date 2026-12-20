"use client";

import {
  BOARD_TEXT_SCALE_DEFAULT,
  BOARD_TEXT_SCALE_MAX,
  BOARD_TEXT_SCALE_MIN,
  BOARD_TEXT_SCALE_STEP,
  boardTextScaleValueText,
  writeBoardTextScale,
} from "./board-text-scale";
import { useBoardTextScale } from "./use-board-text-scale";
import styles from "./board-text-size.module.css";

/**
 * Display setting (#990): a live range slider for the board text size. Lives
 * in the match Setup drawer (practice and online) so it is reachable on
 * desktop, phones and landscape without covering the board permanently; the
 * spectator board has no controls and reads the same per-browser preference.
 */
export function BoardTextSizeControl() {
  const scale = useBoardTextScale();
  const inputId = "board-text-scale";
  const hintId = "board-text-scale-hint";
  return (
    <section
      className={styles.section}
      aria-labelledby="board-display-title"
      data-testid="display-settings"
    >
      <h2 id="board-display-title" className={styles.title}>
        Display
      </h2>
      <div className={styles.field}>
        <div className={styles.head}>
          <label htmlFor={inputId} className={styles.label}>
            Text size
          </label>
          <span className={styles.value} data-testid="board-text-scale-value" aria-hidden="true">
            {boardTextScaleValueText(scale)}
          </span>
        </div>
        <input
          id={inputId}
          className={styles.range}
          data-testid="board-text-scale"
          type="range"
          min={BOARD_TEXT_SCALE_MIN}
          max={BOARD_TEXT_SCALE_MAX}
          step={BOARD_TEXT_SCALE_STEP}
          value={scale}
          aria-valuetext={boardTextScaleValueText(scale)}
          aria-describedby={hintId}
          data-default={scale === BOARD_TEXT_SCALE_DEFAULT ? "true" : undefined}
          onChange={(event) => writeBoardTextScale(Number(event.target.value))}
        />
        <p id={hintId} className={styles.hint}>
          Scales the Might numbers on the board. Card piles keep their size.
        </p>
      </div>
    </section>
  );
}
