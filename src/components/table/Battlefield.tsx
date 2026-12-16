"use client";

import { PlayDestination } from "./play-interaction";
import { MoveDestination } from "./move-interaction";
import { cardInstanceId } from "@/lib/sim/engine";
import type { BattlefieldView } from "@/lib/sim/client";
import { findCatalogCard } from "@/lib/sim/cards";
import { CardImage, useCardPreview } from "@/components/cards";
import { Card, CardList } from "./Card";
import { useLogHighlight } from "./highlight";
import { useBattlefieldFeedback } from "./feedback";
import styles from "./table.module.css";

/** One battlefield: its name, control status, Facedown Zone and units by side. */
export function Battlefield({ battlefield }: { readonly battlefield: BattlefieldView }) {
  const { name, status, statusText, showdown, yourUnits, opponentUnits, gear, facedown } =
    battlefield;
  const highlight = useLogHighlight<HTMLElement>(battlefield.id);
  const feedback = useBattlefieldFeedback(battlefield.id);
  const bothSides = yourUnits.length > 0 && opponentUnits.length > 0;
  const empty = yourUnits.length === 0 && opponentUnits.length === 0 && gear.length === 0;
  const printed = findCatalogCard(name);
  const mightOf = (cards: readonly { might: { effective: number } | null }[]) =>
    cards.reduce((sum, card) => sum + (card.might?.effective ?? 0), 0);
  const yourMight = mightOf(yourUnits);
  const opponentMight = mightOf(opponentUnits);
  const { bind, portal } = useCardPreview(
    {
      name,
      typeLine: "Battlefield",
      imageUrl: printed?.imageUrl ?? null,
      rulesText: printed?.rulesText ?? [],
      landscape: true,
    },
    { clickToOpen: true },
  );
  return (
    <section
      aria-label={`Battlefield ${name}`}
      className={`${styles.battlefield} ${status === "contested" ? styles.contested : ""}`}
      data-status={status}
      data-feedback={feedback?.kind}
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
        <div className={styles.bfTitle}>
          <h3 className={styles.bfName}>{name}</h3>
          <span
            className={`${styles.chip} ${status === "contested" ? styles.chipPrimary : ""}`}
            data-testid="battlefield-status"
          >
            {statusText}
          </span>
        </div>
        {showdown !== null ? (
          <span className={`${styles.chip} ${styles.chipPrimary} ${styles.chipShowdown}`}>
            {showdown}
          </span>
        ) : null}
      </header>
      {battlefield.showdownDetail !== null ? (
        <p className={styles.bfShowdown} data-testid="showdown-detail">
          {battlefield.showdownDetail}
        </p>
      ) : null}
      <div className={styles.bfBody}>
        <div className={styles.bfSide}>
          {opponentUnits.length > 0 ? (
            <div className={styles.bfUnits}>
              {bothSides ? <span className={styles.unitOwner}>Opponent</span> : null}
              <CardList cards={opponentUnits} fan label={`Opponent's units at ${name}`} />
              <span className={styles.bfMight} aria-hidden="true">
                ⚔ {opponentMight}
              </span>
            </div>
          ) : null}
          {printed?.imageUrl ? (
            <button
              type="button"
              className={`${styles.bfArtWrap} ${styles.bfPreview}`}
              aria-label={`Preview ${name}`}
              {...bind}
            >
              <CardImage
                src={printed.imageUrl}
                sizes="(min-width: 900px) 160px, 120px"
                landscape
                frameClassName={styles.bfArt}
              />
            </button>
          ) : (
            <span className={styles.bfRune} aria-hidden="true" />
          )}
          {yourUnits.length > 0 ? (
            <div className={`${styles.bfUnits} ${styles.bfUnitsYou}`}>
              {bothSides ? <span className={styles.unitOwner}>You</span> : null}
              <CardList cards={yourUnits} fan label={`Your units at ${name}`} />
              <span className={styles.bfMight} aria-hidden="true">
                ⚔ {yourMight}
              </span>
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
      {portal}
      {feedback ? (
        <span
          key={feedback.nonce}
          className={`${styles.bfFx} ${styles[`bf_${feedback.kind}`]}`}
          data-feedback-layer={feedback.kind}
          aria-hidden="true"
        />
      ) : null}
    </section>
  );
}
