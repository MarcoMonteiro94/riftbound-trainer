import { PlayDestination } from "./play-interaction";
import { MoveDestination } from "./move-interaction";
import type { PlayLocation } from "@/lib/sim/engine";
import type { ReactNode } from "react";
import styles from "./table.module.css";

export interface ZoneProps {
  /** Where a card from the hand can be played into this zone, when it is a play target. */
  readonly location?: PlayLocation;
  /** `data-area` hook for layout tests (`hand`). */
  readonly area?: string;
  readonly label: string;
  /** Accessible name when the visible label is not unique ("Your Legend"). */
  readonly name?: string;
  /** Shown next to the label ("Hand · 12"). */
  readonly count?: number;
  /** One muted line under the label explaining the zone, when it helps. */
  readonly hint?: string;
  /** Nothing in it: the zone keeps only its corner marks; "Empty" is for screen readers. */
  readonly empty?: boolean;
  readonly grow?: boolean;
  readonly className?: string;
  readonly children?: ReactNode;
}

/** A labelled zone of the table (Base, Legend, Champion, Hand…). */
export function Zone({
  location,
  area,
  label,
  name,
  count,
  hint,
  empty = false,
  grow = false,
  className,
  children,
}: ZoneProps) {
  return (
    <section
      data-area={area}
      aria-label={name ?? label}
      className={[styles.zone, grow ? styles.grow : "", className ?? ""].join(" ")}
    >
      {location ? <PlayDestination location={location} label={label} /> : null}
      {location?.kind === "base" && location.seat !== undefined ? (
        <MoveDestination location={{ kind: "base", seat: location.seat }} label={label} />
      ) : null}
      <h3 className={styles.zoneLabel}>
        {label}
        {count !== undefined ? <span className={styles.zoneCount}> · {count}</span> : null}
      </h3>
      {hint !== undefined ? <p className={styles.zoneHint}>{hint}</p> : null}
      {empty ? <p className={styles.empty}>Empty</p> : children}
    </section>
  );
}
