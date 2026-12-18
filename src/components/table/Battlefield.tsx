"use client";

import { HandCard, HideDestination, PlayDestination } from "./play-interaction";
import { MoveDestination } from "./move-interaction";
import { PickTarget } from "./pick-interaction";
import { cardInstanceId } from "@/lib/sim/engine";
import type { BattlefieldView, CardView } from "@/lib/sim/client";
import { findCatalogCard } from "@/lib/sim/cards";
import { CardImage, useCardPreview } from "@/components/cards";
import { Card, CardList } from "./Card";
import { useLogHighlight } from "./highlight";
import { useBattlefieldFeedback } from "./feedback";
import styles from "./table.module.css";
import { useOpponentName } from "./opponent-name";

/** One battlefield: its name, control status, Facedown Zone and units by side. */
export function Battlefield({
  battlefield,
  viewer,
}: {
  readonly battlefield: BattlefieldView;
  readonly viewer?: string;
}) {
  const { name, status, statusText, showdown, yourUnits, opponentUnits, gear, facedown } =
    battlefield;
  const opponentName = useOpponentName();
  const highlight = useLogHighlight<HTMLElement>(battlefield.id);
  const feedback = useBattlefieldFeedback(battlefield.id);
  const bothSides = yourUnits.length > 0 && opponentUnits.length > 0;
  // Loose gear (not attached) sits small in its controller's row, never under the art (#618).
  const opponentGear = gear.filter((card) => viewer !== undefined && card.controller !== viewer);
  const yourGear = gear.filter((card) => !opponentGear.includes(card));
  const empty = yourUnits.length === 0 && opponentUnits.length === 0 && gear.length === 0;
  const printed = findCatalogCard(name);
  const controllerSide =
    battlefield.controller === null
      ? undefined
      : battlefield.controller === viewer
        ? "you"
        : "opponent";
  const unitCount = yourUnits.length + opponentUnits.length;
  // Which rows hold cards: a battlefield with one side only gives that side the
  // room of the empty one, so its units show at Base size (#642).
  const opponentRow = opponentUnits.length > 0 || opponentGear.length > 0;
  const yourRow = yourUnits.length > 0 || yourGear.length > 0;
  const sides =
    opponentRow && yourRow ? "both" : opponentRow ? "opponent" : yourRow ? "you" : "none";
  const { bind, portal } = useCardPreview(
    {
      name,
      typeLine: "Battlefield",
      imageUrl: printed?.imageUrl ?? null,
      rulesText: printed?.rulesText ?? [],
      landscape: true,
    },
    { clickToOpen: true, mouseClickHovers: true, placement: "beside" },
  );
  return (
    <section
      aria-label={`Battlefield ${name}`}
      className={`${styles.battlefield} ${status === "contested" ? styles.contested : ""}`}
      data-status={status}
      data-controller={controllerSide}
      data-feedback={feedback?.kind}
      data-area="battlefield"
      data-card-id={battlefield.id}
      data-battlefield-id={battlefield.id}
      {...highlight}
    >
      <PlayDestination
        location={{ kind: "battlefield", id: cardInstanceId(battlefield.id) }}
        label={name}
      />
      <HideDestination battlefieldId={battlefield.id} label={name} />
      <MoveDestination
        location={{ kind: "battlefield", id: cardInstanceId(battlefield.id) }}
        label={name}
      />
      <PickTarget id={battlefield.id} label={name} className={styles.bfPick} otherwise={null}>
        <span aria-hidden="true">Choose</span>
      </PickTarget>
      <header className={styles.bfHead}>
        <div className={styles.bfTitle}>
          <h3 className={styles.bfName} title={battlefield.note ?? undefined}>
            {name}
          </h3>
          {battlefield.note !== null ? (
            <span className={styles.srOnly} data-testid="battlefield-note">
              {battlefield.note}
            </span>
          ) : null}
          <span className={styles.srOnly} data-testid="battlefield-status">
            {statusText}
          </span>
        </div>
        {showdown !== null ? (
          <span className={`${styles.chip} ${styles.chipPrimary} ${styles.chipShowdown}`}>
            {showdown}
          </span>
        ) : null}
        {/* #683: the opponent's Might joins the header row, so it never sits on the chip. */}
        <MightBadge side="opponent" might={battlefield.opponentMight} />
        <b className={styles.bfUnitCount} aria-hidden="true" data-testid="battlefield-unit-count">
          {unitCount}
        </b>
      </header>
      {battlefield.showdownDetail !== null ? (
        <p className={styles.bfShowdown} data-testid="showdown-detail">
          {battlefield.showdownDetail}
        </p>
      ) : null}
      <div className={styles.bfBody}>
        <div className={styles.bfSide} data-sides={sides}>
          {opponentRow ? (
            <div className={styles.bfUnits}>
              {bothSides ? <span className={styles.unitOwner}>{opponentName}</span> : null}
              <div className={styles.bfRow}>
                {opponentUnits.length > 0 ? (
                  <CardList
                    cards={opponentUnits}
                    fan
                    stack
                    label={`${opponentName}'s units at ${name}`}
                  />
                ) : null}
                <LooseGear cards={opponentGear} label={`${opponentName}'s gear at ${name}`} />
              </div>
            </div>
          ) : null}
          {printed?.imageUrl ? (
            <button
              type="button"
              className={`${styles.bfArtWrap} ${styles.bfPreview}`}
              aria-label={`Preview ${name}`}
              data-bf-art=""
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
            <span className={styles.bfRune} aria-hidden="true" data-bf-art="" />
          )}
          {yourRow ? (
            <div className={`${styles.bfUnits} ${styles.bfUnitsYou}`}>
              {bothSides ? <span className={styles.unitOwner}>You</span> : null}
              <div className={styles.bfRow}>
                {yourUnits.length > 0 ? (
                  <CardList cards={yourUnits} fan stack label={`Your units at ${name}`} />
                ) : null}
                <LooseGear cards={yourGear} label={`Your gear at ${name}`} />
              </div>
            </div>
          ) : null}
          {empty ? <p className={styles.empty}>No units</p> : null}
        </div>
        {facedown !== null ? (
          <section
            aria-label={`Facedown Zone at ${name}`}
            className={styles.facedown}
            data-own={facedown.controller === viewer ? "true" : undefined}
          >
            {/* #643: a visible tag, so a small facedown card never reads as a plain unit. */}
            <span className={styles.facedownLabel} aria-hidden="true" data-testid="facedown-label">
              Facedown
            </span>
            {facedown.controller === viewer ? (
              <HandCard card={facedown} size="board" className={styles.facedownSlot}>
                <Card card={facedown} />
              </HandCard>
            ) : (
              <Card card={facedown} />
            )}
          </section>
        ) : null}
      </div>
      <MightBadge side="you" might={battlefield.yourMight} />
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

/** Gear at a battlefield attached to no unit there: small cards at the end of its side's row. */
function LooseGear({ cards, label }: { cards: readonly CardView[]; label: string }) {
  if (cards.length === 0) return null;
  return (
    <div className={styles.bfGear} data-testid="battlefield-gear">
      <CardList cards={cards} label={label} />
    </div>
  );
}

/**
 * #506: a side's total Might, in a notch of the battlefield edge on its
 * owner's side (bottom for you, top for the opponent). None without units.
 */
function MightBadge({
  side,
  might,
}: {
  readonly side: "you" | "opponent";
  readonly might: number | null;
}) {
  const opponentName = useOpponentName();
  if (might === null) return null;
  const whose = side === "you" ? "Your" : `${opponentName}'s`;
  return (
    <span
      className={styles.bfMight}
      data-side={side}
      data-testid="battlefield-might"
      role="img"
      aria-label={`${whose} Might here: ${might}`}
    >
      <svg viewBox="0 0 12 12" aria-hidden="true" className={styles.bfMightIcon}>
        <path d="M1.5 1.5L8 8M10.5 1.5L4 8M6.8 9.6l3-3M2.2 6.6l3 3M8.6 8.6l1.9 1.9M3.4 8.6l-1.9 1.9" />
      </svg>
      <b>{might}</b>
    </span>
  );
}
