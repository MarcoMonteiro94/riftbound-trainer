"use client";

import { PlayDestination } from "./play-interaction";
import { MoveDestination } from "./move-interaction";
import { cardInstanceId } from "@/lib/sim/engine";
import type { BattlefieldView } from "@/lib/sim/client";
import { Card, CardList } from "./Card";
import { useLogHighlight } from "./highlight";
import styles from "./table.module.css";

/** One battlefield: its name, control status, Facedown Zone and units by side. */
export function Battlefield({ battlefield }: { readonly battlefield: BattlefieldView }) {
  const { name, status, statusText, showdown, yourUnits, opponentUnits, gear, facedown } =
    battlefield;
  const highlight = useLogHighlight<HTMLElement>(battlefield.id);
  const bothSides = yourUnits.length > 0 && opponentUnits.length > 0;
  const empty = yourUnits.length === 0 && opponentUnits.length === 0 && gear.length === 0;
  return (
    <section
      aria-label={`Battlefield ${name}`}
      className={`${styles.battlefield} ${status === "contested" ? styles.contested : ""}`}
      data-status={status}
      data-area="battlefield"
      {...highlight}
    >
      <PlayDestination
        location={{ kind: "battlefield", id: cardInstanceId(battlefield.id) }}
        label={name}
      />
      <MoveDestination
        location={{ kind: "battlefield", id: cardInstanceId(battlefield.id) }}
        label={name}
      />
      <header className={styles.bfHead}>
        <h3 className={styles.bfName}>{name}</h3>
        <span
          className={`${styles.chip} ${status === "contested" ? styles.chipPrimary : ""}`}
          data-testid="battlefield-status"
        >
          {statusText}
        </span>
        {showdown !== null ? (
          <span className={`${styles.chip} ${styles.chipPrimary}`}>{showdown}</span>
        ) : null}
      </header>
      {battlefield.showdownDetail !== null ? (
        <p className={styles.bfShowdown} data-testid="showdown-detail">
          {battlefield.showdownDetail}
        </p>
      ) : null}
      <div className={styles.bfBody}>
        <div className={styles.bfSides}>
          {opponentUnits.length > 0 ? (
            <div className={styles.bfSide}>
              {bothSides ? <span className={styles.zoneLabel}>Opponent</span> : null}
              <CardList cards={opponentUnits} label={`Opponent's units at ${name}`} />
            </div>
          ) : null}
          {yourUnits.length > 0 ? (
            <div className={styles.bfSide}>
              {bothSides ? <span className={styles.zoneLabel}>You</span> : null}
              <CardList cards={yourUnits} label={`Your units at ${name}`} />
            </div>
          ) : null}
          {gear.length > 0 ? <CardList cards={gear} label={`Gear at ${name}`} /> : null}
          {empty ? <p className={styles.empty}>No units</p> : null}
        </div>
        {facedown !== null ? (
          <section aria-label={`Facedown Zone at ${name}`} className={styles.facedown}>
            <span className={styles.zoneLabel}>Facedown</span>
            <Card card={facedown} />
          </section>
        ) : null}
      </div>
    </section>
  );
}
