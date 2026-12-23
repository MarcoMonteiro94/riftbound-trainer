"use client";

import { useState } from "react";
import { HandCard, HideDestination, PlayDestination } from "./play-interaction";
import { MoveDestination } from "./move-interaction";
import { PickTarget } from "./pick-interaction";
import { cardInstanceId } from "@/lib/sim/engine";
import { spectatorSeatName, type BattlefieldView, type CardView } from "@/lib/sim/client";
import { findCatalogCard } from "@/lib/sim/cards";
import { CardImage, useCardPreview } from "@/components/cards";
import { Card, CardList } from "./Card";
import { useLogHighlight } from "./highlight";
import { useBattlefieldFeedback } from "./feedback";
import styles from "./table.module.css";
import { useOpponentName } from "./opponent-name";
import { seatPossessive, useSeatPlate } from "./player-names";

/** One battlefield: its name, control status, Facedown Zone and units by side. */
export function Battlefield({
  battlefield,
  viewer,
  spectator = false,
}: {
  readonly battlefield: BattlefieldView;
  readonly viewer?: string;
  /** Spectator board (#929): neutral "Player 1"/"Player 2" labels. */
  readonly spectator?: boolean;
}) {
  const { name, status, statusText, showdown, yourUnits, opponentUnits, gear, facedown } =
    battlefield;
  const opponentName = useOpponentName();
  const viewerSeat = viewer === "p2" ? "p2" : "p1";
  const viewerName = useSeatPlate(viewerSeat)?.name ?? spectatorSeatName(viewerSeat);
  const otherName = useSeatPlate(viewerSeat === "p1" ? "p2" : "p1")?.name;
  const yourLabel = spectator ? viewerName : "You";
  const opponentLabel = spectator
    ? (otherName ?? spectatorSeatName(viewerSeat === "p1" ? "p2" : "p1"))
    : opponentName;
  const highlight = useLogHighlight<HTMLElement>(battlefield.id);
  const feedback = useBattlefieldFeedback(battlefield.id);
  const bothSides = yourUnits.length > 0 && opponentUnits.length > 0;
  // Loose gear (not attached) sits small in its controller's row, never under the art (#618).
  const opponentGear = gear.filter((card) => viewer !== undefined && card.controller !== viewer);
  const yourGear = gear.filter((card) => !opponentGear.includes(card));
  const empty = yourUnits.length === 0 && opponentUnits.length === 0 && gear.length === 0;
  const [youLaid, setYouLaid] = useState(false);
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
    { clickToOpen: true, placement: "beside" },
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
        <MightBadge
          side="opponent"
          might={battlefield.opponentMight}
          spectator={spectator}
          viewer={viewerSeat}
        />
        {youLaid ? (
          <MightBadge
            side="you"
            might={battlefield.yourMight}
            spectator={spectator}
            viewer={viewerSeat}
          />
        ) : null}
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
        <div className={styles.bfSide} data-sides={sides} data-bf-side="">
          {opponentRow ? (
            <div className={styles.bfUnits} data-unit-row="opponent">
              {bothSides ? <span className={styles.unitOwner}>{opponentLabel}</span> : null}
              <div className={styles.bfRow}>
                {opponentUnits.length > 0 ? (
                  <CardList
                    cards={opponentUnits}
                    fan
                    stack
                    label={`${seatPossessive(opponentLabel)} units at ${name}`}
                  />
                ) : null}
                <LooseGear
                  cards={opponentGear}
                  label={`${seatPossessive(opponentLabel)} gear at ${name}`}
                />
              </div>
            </div>
          ) : null}
          {printed?.imageUrl ? (
            <button
              type="button"
              className={`${styles.bfArtWrap} ${styles.bfPreview}`}
              aria-label={`Preview ${name}`}
              aria-haspopup="dialog"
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
            <div className={`${styles.bfUnits} ${styles.bfUnitsYou}`} data-unit-row="you">
              {bothSides ? <span className={styles.unitOwner}>{yourLabel}</span> : null}
              <div className={styles.bfRow}>
                {yourUnits.length > 0 ? (
                  <CardList
                    cards={yourUnits}
                    fan
                    stack
                    label={`${seatPossessive(yourLabel)} units at ${name}`}
                    onFanLaidChange={setYouLaid}
                  />
                ) : null}
                <LooseGear
                  cards={yourGear}
                  label={`${seatPossessive(yourLabel)} gear at ${name}`}
                />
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
      {youLaid ? null : (
        <MightBadge
          side="you"
          might={battlefield.yourMight}
          spectator={spectator}
          viewer={viewerSeat}
        />
      )}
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
  spectator = false,
  viewer = "p1",
}: {
  readonly side: "you" | "opponent";
  readonly might: number | null;
  readonly spectator?: boolean;
  readonly viewer?: "p1" | "p2";
}) {
  const opponentName = useOpponentName();
  const seat = side === "you" ? viewer : viewer === "p1" ? "p2" : "p1";
  const seatName = useSeatPlate(seat)?.name ?? spectatorSeatName(seat);
  if (might === null) return null;
  const whose = spectator
    ? seatPossessive(seatName)
    : side === "you"
      ? "Your"
      : `${opponentName}'s`;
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
