"use client";

/**
 * "Main button" group in the match Setup (#1294): Center (default) and Classic
 * on desktop, each with a small diagram and one line of help. Real radios, so
 * keyboard and focus work; changing one applies to the table at once and is
 * saved on this device. Phones do not show the group yet.
 */

import {
  MAIN_BUTTON_POSITIONS,
  writeMainButtonPosition,
  type MainButtonPosition,
} from "./main-button-position";
import { useMainButtonPosition } from "./use-main-button-position";
import styles from "./main-button-position.module.css";

const NAMES: Readonly<Record<MainButtonPosition, string>> = {
  center: "Center",
  classic: "Classic",
};

const HELP: Readonly<Record<MainButtonPosition, string>> = {
  center: "Between the battlefields and your zone.",
  classic: "Resolve in this side panel, Pass Focus on the battlefield, End Turn in the column.",
};

/** A miniature of the 1440x900 table with the main button's place highlighted. */
function PositionDiagram({ position }: { readonly position: MainButtonPosition }) {
  const center = position === "center";
  const up = center ? 60 : 0;
  const button = center ? { x: 494, y: 543, w: 200, h: 48 } : { x: 1056, y: 459, w: 127, h: 54 };
  return (
    <svg viewBox="0 0 1440 900" aria-hidden="true" className={styles.diagram}>
      <rect x="139" y={305 - up} width="451" height="291" className={styles.zone} />
      <rect x="598" y={305 - up} width="451" height="291" className={styles.zone} />
      <rect x="440" y="740" width="310" height="150" className={styles.zone} />
      <rect x="440" y="20" width="310" height={center ? 60 : 100} className={styles.zone} />
      <rect x="1189" y="6" width="245" height="888" className={styles.rail} />
      <rect
        x={button.x}
        y={button.y}
        width={button.w}
        height={button.h}
        rx="6"
        className={styles.marker}
      />
    </svg>
  );
}

export function MainButtonPositionControl() {
  const position = useMainButtonPosition();
  const helpId = "main-button-position-help";
  return (
    <section
      className={styles.section}
      aria-labelledby="main-button-title"
      data-testid="main-button-settings"
    >
      <fieldset className={styles.fieldset} aria-describedby={helpId}>
        <legend id="main-button-title" className={styles.title}>
          Main button
        </legend>
        <p className={styles.intro}>Where Resolve, Pass Focus and End Turn appear.</p>
        <div className={styles.options}>
          {MAIN_BUTTON_POSITIONS.map((option) => (
            <label key={option} className={styles.option}>
              <input
                type="radio"
                name="main-button-position"
                value={option}
                checked={position === option}
                aria-describedby={helpId}
                onChange={() => writeMainButtonPosition(option)}
              />
              <PositionDiagram position={option} />
              <span className={styles.name}>
                {NAMES[option]}
                {option === "center" ? <small className={styles.default}>Default</small> : null}
              </span>
            </label>
          ))}
        </div>
        <p id={helpId} className={styles.help} data-testid="main-button-help">
          {HELP[position]}
        </p>
      </fieldset>
    </section>
  );
}
