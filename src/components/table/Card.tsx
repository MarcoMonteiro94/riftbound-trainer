"use client";

import { useContext } from "react";
import { CardImage, useCardPreview, type PreviewCard } from "@/components/cards";
import { useLogHighlight } from "./highlight";
import { useCardFeedback } from "./feedback";
import { HandCard, UnplayableReasonContext } from "./play-interaction";
import { UnitCard } from "./move-interaction";
import { PickCard } from "./pick-interaction";
import { useTargeting } from "./targeting";
import { fanSlots } from "./hand-fan";
import type { CSSProperties } from "react";
import type { CardView, MightView } from "@/lib/sim/client";
import type { Domain, PowerSymbol } from "@/lib/sim/engine";
import styles from "./table.module.css";

const domainColor = (domain: Domain | undefined) =>
  domain === undefined ? "var(--color-fill-2)" : `var(--color-domain-${domain})`;

const POWER_NAMES: Readonly<Record<PowerSymbol, string>> = {
  fury: "Fury",
  calm: "Calm",
  mind: "Mind",
  body: "Body",
  chaos: "Chaos",
  order: "Order",
  C: "Power of its domain",
  A: "Power of any domain",
};

function mightTone(might: MightView): string {
  if (might.effective > might.printed) return styles.mightUp!;
  if (might.effective < might.printed) return styles.mightDown!;
  return "";
}

export interface CardProps {
  readonly card: CardView;
  /** `hand` is a little larger on desktop. */
  readonly size?: "board" | "hand";
  /** Where the large preview floats: near the hand or centered on the field. */
  readonly previewPlacement?: "auto" | "center" | "hand";
}

const TYPE_NAMES: Readonly<Record<string, string>> = {
  unit: "Unit",
  gear: "Gear",
  spell: "Spell",
  rune: "Rune",
  battlefield: "Battlefield",
  legend: "Legend",
};

/** A hidden or Facedown card has no preview: it would give away what the viewer must not see. */
export function previewOf(card: CardView): PreviewCard | null {
  if (card.hidden || card.facedown) return null;
  return {
    name: card.name,
    typeLine: card.type === null ? null : (TYPE_NAMES[card.type] ?? null),
    imageUrl: card.imageUrl,
    rulesText: card.rulesText,
    landscape: card.type === "battlefield",
  };
}

/** One card, read-only. Its accessible name carries every state shown. */
export function Card({ card, size = "board", previewPlacement }: CardProps) {
  const highlight = useLogHighlight<HTMLDivElement>(card.id);
  const feedback = useCardFeedback(card.id);
  const preview = previewOf(card);
  const unplayableReason = useContext(UnplayableReasonContext);
  const targeting = useTargeting();
  const { bind, portal } = useCardPreview(preview, {
    notice: unplayableReason ? `Can't play: ${unplayableReason}` : null,
    placement: previewPlacement ?? (size === "hand" ? "hand" : "center"),
  });
  const sizeClass = size === "hand" ? styles.cardHand : "";
  if (card.hidden) {
    return (
      <div
        role="img"
        aria-label={card.label}
        className={`${styles.card} ${styles.cardBack} ${sizeClass}`}
        data-hidden="true"
        data-owner={card.owner}
      />
    );
  }
  const style = {
    "--card-tone": domainColor(card.domains[0]),
    "--card-tone-2": domainColor(card.domains[1] ?? card.domains[0]),
  } as CSSProperties;
  const classes = [
    styles.card,
    sizeClass,
    card.exhausted ? styles.exhausted : "",
    card.stunned ? styles.stunned : "",
    card.facedown ? styles.facedownCard : "",
  ].join(" ");
  const showCost = card.energyCost !== null && (card.energyCost > 0 || card.powerCost.length > 0);
  return (
    <>
      <div
        role="img"
        aria-label={card.label}
        title={preview === null ? card.label : undefined}
        tabIndex={preview === null ? undefined : -1}
        className={classes}
        style={style}
        data-exhausted={card.exhausted || undefined}
        data-damage={card.damage || undefined}
        data-stunned={card.stunned || undefined}
        data-buff={card.buffs > 0 ? card.buffs : undefined}
        data-feedback={feedback?.kind}
        data-card-type={card.type ?? undefined}
        data-owner={card.owner}
        data-card-id={card.id}
        data-target={
          targeting === null ? undefined : targeting.eligible.has(card.id) ? "target" : "illegal"
        }
        {...highlight}
        {...bind}
      >
        <CardImage
          src={card.imageUrl}
          sizes={size === "hand" ? "80px" : "72px"}
          frameClassName={styles.cardArt}
        />
        <span className={styles.cardTop} aria-hidden="true">
          {showCost ? (
            <span className={styles.cost}>
              {card.energyCost}
              {card.powerCost.map((symbol, index) => (
                <i
                  key={index}
                  className={styles.powerPip}
                  title={POWER_NAMES[symbol]}
                  style={{
                    background: domainColor(
                      symbol === "A" ? undefined : symbol === "C" ? card.domains[0] : symbol,
                    ),
                  }}
                />
              ))}
            </span>
          ) : (
            <span />
          )}
          {card.damage > 0 ? <span className={styles.damage}>{card.damage}</span> : null}
        </span>
        <span className={styles.cardName} aria-hidden="true">
          {card.name}
        </span>
        {card.keywords.length > 0 ? (
          <span className={styles.cardKeywords} aria-hidden="true">
            {card.keywords.join(" · ")}
          </span>
        ) : null}
        {card.might !== null ? (
          <span className={styles.cardBottom} aria-hidden="true">
            {card.buffs > 0 ? <span className={styles.buff}>+{card.buffs}</span> : <span />}
            <span className={`${styles.might} ${mightTone(card.might)}`}>
              {card.might.effective}
            </span>
          </span>
        ) : null}
        {feedback ? (
          <span
            key={feedback.nonce}
            className={`${styles.cardFx} ${styles[`fx_${feedback.kind}`]}`}
            data-feedback-layer={feedback.kind}
            aria-hidden="true"
          />
        ) : null}
      </div>
      {portal}
    </>
  );
}

/**
 * A list of cards; `strip` scrolls horizontally inside its own band.
 * `playable` makes each card a play button (the viewer's hand and Champion Zone).
 */
export function CardList({
  cards,
  size,
  strip = false,
  fan = false,
  label,
  playable = size === "hand",
}: {
  readonly cards: readonly CardView[];
  readonly size?: "board" | "hand";
  readonly strip?: boolean;
  /** A hand fan: overlapping cards that always fit their band without scrolling. */
  readonly fan?: boolean;
  readonly label?: string;
  readonly playable?: boolean;
}) {
  const className = fan ? styles.fan : strip ? styles.strip : styles.cards;
  const style = fan
    ? ({
        "--hand-count": Math.max(cards.length, 1),
        "--exhausted-count": cards.filter((card) => card.exhausted).length,
      } as CSSProperties)
    : undefined;
  const arc = fan && size === "hand" ? fanSlots(cards.length) : null;
  return (
    <ul className={className} aria-label={label} style={style} tabIndex={strip ? 0 : undefined}>
      {cards.map((card, index) => {
        const slot = arc?.[index];
        return (
          <li
            key={card.id}
            className={styles.cardSlot}
            style={
              slot === undefined
                ? undefined
                : ({
                    "--fan-angle": `${slot.angle}deg`,
                    "--fan-drop": `${slot.drop}px`,
                  } as CSSProperties)
            }
            data-fan-angle={slot?.angle}
            data-fan-drop={slot?.drop}
          >
            <PickCard
              card={card}
              otherwise={
                playable ? (
                  <HandCard card={card} size={size}>
                    <Card card={card} size={size} />
                  </HandCard>
                ) : (
                  <UnitCard card={card}>
                    <Card card={card} size={size} />
                  </UnitCard>
                )
              }
            >
              <Card card={card} size={size} />
            </PickCard>
          </li>
        );
      })}
    </ul>
  );
}
