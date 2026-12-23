"use client";

/**
 * "Main button" group in the match Setup (#1294, #1295): the five positions of
 * the approved prototype on desktop and phones, each with a small diagram and
 * one line of help. Real radios, so keyboard and focus work; changing one
 * applies to the table at once and is saved on this device. The diagram and
 * the help follow the layout: Center on desktop, Classic on phones.
 */

import {
  MAIN_BUTTON_POSITIONS,
  writeMainButtonPosition,
  type MainButtonPosition,
} from "./main-button-position";
import {
  useDefaultMainButtonPosition,
  useMainButtonLandscape,
  useMainButtonPosition,
} from "./use-main-button-position";
import styles from "./main-button-position.module.css";

const NAMES: Readonly<Record<MainButtonPosition, string>> = {
  center: "Center",
  side: "Side column",
  hand: "Beside the hand",
  table: "Click the table",
  classic: "Classic",
};

const PHONE_NAMES: Readonly<Partial<Record<MainButtonPosition, string>>> = {
  table: "Tap the table",
};

const HELP: Readonly<Record<"desktop" | "phone", Readonly<Record<MainButtonPosition, string>>>> = {
  desktop: {
    center: "Between the battlefields and your zone.",
    side: "In the column beside the table.",
    hand: "To the right of your hand.",
    table: "Click any empty spot on the battlefields. End Turn stays a button.",
    classic: "Resolve in this side panel, Pass Focus on the battlefield, End Turn in the column.",
  },
  phone: {
    center: "Between the battlefields.",
    side: "Below your score, on the left.",
    hand: "Above your hand, on the right.",
    table: "Tap any empty spot on the battlefields. End Turn stays a button.",
    classic: "Resolve and Pass Focus on the right, End Turn on the left.",
  },
};

type Rect = readonly [x: number, y: number, w: number, h: number];

const PHONE_MARKS: Readonly<Record<Exclude<MainButtonPosition, "classic" | "table">, Rect>> = {
  center: [146, 400, 98, 44],
  side: [5, 515, 84, 50],
  hand: [258, 517, 124, 48],
};

const DESKTOP_MARKS: Readonly<Record<Exclude<MainButtonPosition, "classic" | "table">, Rect>> = {
  center: [494, 543, 200, 48],
  side: [1056, 445, 127, 72],
  hand: [868, 806, 176, 62],
};

const CLASSIC_DESKTOP: readonly Rect[] = [
  [1201, 386, 222, 32],
  [906, 463, 138, 28],
  [1056, 459, 127, 54],
];

const CLASSIC_PHONE: readonly Rect[] = [
  [294, 519, 74, 44],
  [5, 515, 84, 50],
];

const LANDSCAPE_MARKS: Readonly<Record<Exclude<MainButtonPosition, "classic" | "table">, Rect>> = {
  center: [666, 178, 98, 44],
  side: [669, 178, 92, 44],
  hand: [653, 176, 124, 44],
};

const CLASSIC_LANDSCAPE: readonly Rect[] = [
  [641, 228, 148, 44],
  [669, 178, 92, 44],
];

function SvgRect({
  rect,
  className,
  radius = 6,
}: {
  readonly rect: Rect;
  readonly className: string | undefined;
  readonly radius?: number;
}) {
  const [x, y, w, h] = rect;
  return <rect x={x} y={y} width={w} height={h} rx={radius} className={className} />;
}

/** A miniature of the table with the main button's place highlighted. */
function PositionDiagram({
  position,
  phone,
  landscape,
}: {
  readonly position: MainButtonPosition;
  readonly phone: boolean;
  readonly landscape: boolean;
}) {
  const bf: readonly Rect[] = landscape
    ? [
        [43, 90, 289, 158],
        [340, 90, 289, 158],
      ]
    : phone
      ? [
          [6, 271, 186, 206],
          [199, 271, 185, 206],
        ]
      : [
          [139, 305, 451, 291],
          [598, 305, 451, 291],
        ];
  const base: Rect = landscape
    ? [40, 320, 592, 68]
    : phone
      ? [110, 715, 170, 75]
      : [440, 740, 310, 150];
  const hand: Rect = landscape ? [40, 2, 592, 86] : phone ? [58, 8, 232, 74] : [440, 20, 310, 100];
  const rail: Rect | null = landscape ? [635, 178, 160, 162] : phone ? null : [1189, 6, 245, 888];
  const marks: readonly Rect[] =
    position === "classic"
      ? landscape
        ? CLASSIC_LANDSCAPE
        : phone
          ? CLASSIC_PHONE
          : CLASSIC_DESKTOP
      : position === "table"
        ? bf
        : [(landscape ? LANDSCAPE_MARKS : phone ? PHONE_MARKS : DESKTOP_MARKS)[position]];
  return (
    <svg
      viewBox={landscape ? "0 0 844 390" : phone ? "0 0 390 844" : "0 0 1440 900"}
      aria-hidden="true"
      className={styles.diagram}
    >
      {bf.map((rect, index) => (
        <SvgRect key={`bf-${index}`} rect={rect} className={styles.zone} />
      ))}
      <SvgRect rect={base} className={styles.hand} />
      <SvgRect rect={hand} className={styles.hand} />
      {rail !== null ? <SvgRect rect={rail} className={styles.rail} /> : null}
      {marks.map((rect, index) => (
        <SvgRect
          key={`mark-${index}`}
          rect={rect}
          className={position === "table" ? styles.markerSoft : styles.marker}
          radius={phone ? 6 : 10}
        />
      ))}
    </svg>
  );
}

export function MainButtonPositionControl() {
  const position = useMainButtonPosition();
  const fallback = useDefaultMainButtonPosition();
  const phone = fallback === "classic";
  const landscape = useMainButtonLandscape();
  const defaultPosition = fallback;
  const helpId = "main-button-position-help";
  return (
    <section
      className={styles.section}
      aria-labelledby="main-button-title"
      data-testid="main-button-settings"
      data-layout={phone ? (landscape ? "landscape" : "phone") : "desktop"}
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
              <PositionDiagram position={option} phone={phone} landscape={landscape} />
              <span className={styles.name}>
                {(phone ? PHONE_NAMES[option] : undefined) ?? NAMES[option]}
                {option === defaultPosition ? (
                  <small className={styles.default}>Default</small>
                ) : null}
              </span>
            </label>
          ))}
        </div>
        <p id={helpId} className={styles.help} data-testid="main-button-help">
          {HELP[phone ? "phone" : "desktop"][position]}
        </p>
      </fieldset>
    </section>
  );
}
