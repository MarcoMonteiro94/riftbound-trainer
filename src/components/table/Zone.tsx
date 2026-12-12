import type { ReactNode } from "react";
import styles from "./table.module.css";

export interface ZoneProps {
  readonly label: string;
  /** Accessible name when the visible label is not unique ("Your Legend"). */
  readonly name?: string;
  /** Shown next to the label ("Hand · 12"). */
  readonly count?: number;
  /** Nothing in it: shows "Empty" instead of the children. */
  readonly empty?: boolean;
  readonly grow?: boolean;
  readonly className?: string;
  readonly children?: ReactNode;
}

/** A labelled zone of the table (Base, Legend, Champion, Hand…). */
export function Zone({
  label,
  name,
  count,
  empty = false,
  grow = false,
  className,
  children,
}: ZoneProps) {
  return (
    <section
      aria-label={name ?? label}
      className={[styles.zone, grow ? styles.grow : "", className ?? ""].join(" ")}
    >
      <h3 className={styles.zoneLabel}>
        {label}
        {count !== undefined ? <span className={styles.zoneCount}> · {count}</span> : null}
      </h3>
      {empty ? <p className={styles.empty}>Empty</p> : children}
    </section>
  );
}
