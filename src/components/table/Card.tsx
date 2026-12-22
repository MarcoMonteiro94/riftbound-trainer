"use client";

import Image from "next/image";
import { useContext, useState, type ContextType, type MouseEvent } from "react";
import { CardImage, useCardPreview, type PreviewCard } from "@/components/cards";
import { useLogHighlight } from "./highlight";
import { useCardFeedback } from "./feedback";
import { CardControlContext } from "./card-control";
import { HandCard, PlayContext, UnplayableReasonContext } from "./play-interaction";
import { AbilityCard, AbilityContext } from "./ability-interaction";
import { MoveContext, UnitCard } from "./move-interaction";
import { PickCard, PickTarget, usePick, useTargetMark } from "./pick-interaction";
import { fanSlots } from "./hand-fan";
import { useTargeting } from "./targeting";
import { EquippedSlot, useUnitTapSlot } from "./equipment-touch";
import { baseIsWide, unitStackKey, unitStacks } from "./unit-stack";
import { useSeatCosmetics } from "./cosmetics-context";
import { cardbackAssetUrl } from "@/lib/cosmetics";
import type { CSSProperties, ReactNode } from "react";
import type { CardView, MightView } from "@/lib/sim/client";
import type { Domain, PowerSymbol } from "@/lib/sim/engine";
import styles from "./table.module.css";
import playStyles from "./play.module.css";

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

/** "Unit", or "Unit token" for a token (#754). */
function typeLineOf(card: CardView): string | null {
  const name = card.type === null ? null : (TYPE_NAMES[card.type] ?? null);
  return name !== null && card.token === true ? `${name} token` : name;
}

/**
 * A token with no print (Sand Soldier, Tentacle, Shadow Clone, Ionian; #754): a token frame
 * with its name, type and tags over the art of the card that creates it (#865), cropped as a
 * backdrop; the Might badge comes from the card itself. A failed backdrop leaves the frame.
 */
function TokenPlaceholder({ card }: { card: CardView }) {
  const backdrop = card.tokenBackdropUrl ?? null;
  const [failedBackdrop, setFailedBackdrop] = useState<string | null>(null);
  return (
    <span className={styles.tokenPlaceholder} data-testid="token-placeholder" aria-hidden="true">
      {backdrop !== null && failedBackdrop !== backdrop ? (
        <Image
          src={backdrop}
          alt=""
          width={500}
          height={700}
          sizes="256px"
          quality={90}
          className={styles.tokenBackdropArt}
          data-testid="token-backdrop-art"
          onError={() => setFailedBackdrop(backdrop)}
        />
      ) : null}
      <span className={styles.tokenBody}>
        <span className={styles.tokenName}>{card.name}</span>
        <span className={styles.tokenType}>{typeLineOf(card)}</span>
        {card.tags && card.tags.length > 0 ? (
          <span className={styles.tokenTags}>{card.tags.join(" · ")}</span>
        ) : null}
      </span>
    </span>
  );
}

/** A hidden or Facedown card has no preview: it would give away what the viewer must not see. */
export function previewOf(card: CardView): PreviewCard | null {
  if (card.hidden || card.facedown) return null;
  return {
    name: card.name,
    typeLine: typeLineOf(card),
    imageUrl: card.imageUrl,
    rulesText: card.rulesText,
    landscape: card.type === "battlefield",
  };
}

/** The link glyph of an Attachment (Equipment attached to a unit or vice versa). */
function AttachIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="8"
      height="8"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

/** The stun glyph: a small lightning strike inside the Stunned chip (#1260). */
function StunIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="9" height="9">
      <path
        d="M13.5 2 4.5 13.5H11l-1 8.5 9-11.5h-6.5L13.5 2Z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** One card, read-only. Its accessible name carries every state shown. */
export function Card({ card, size = "board", previewPlacement }: CardProps) {
  const highlight = useLogHighlight<HTMLDivElement>(card.id);
  const feedback = useCardFeedback(card.id);
  const preview = previewOf(card);
  const unplayableReason = useContext(UnplayableReasonContext);
  const controlled = useContext(CardControlContext);
  const targetMark = useTargetMark(card.id);
  const pick = usePick();
  const play = useContext(PlayContext);
  const move = useContext(MoveContext);
  const targeting = useTargeting();
  // #928: a tap on a card that answers a pending choice selects it; the large
  // peek over the board would cover the table while the choice is being made.
  const pickTarget = pick !== null && pick.onTable && pick.eligible.has(card.id);
  // #1045: a tap that acts (hand card, move, pick, ability, equip) or a tap while
  // the table is choosing a play, a target or a move must not open the floating
  // peek over the board and hide "Play here"/targets. Reading stays easy: long
  // press opens the dialog and the action bar carries the View card button.
  const choosing =
    (play?.selected ?? null) !== null ||
    (move?.selected.length ?? 0) > 0 ||
    targeting !== null ||
    (pick !== null && pick.onTable);
  const { bind, portal } = useCardPreview(preview, {
    notice: unplayableReason ? `Can't play: ${unplayableReason}` : null,
    placement: previewPlacement ?? (size === "hand" ? "hand" : "center"),
    // #725: a mouse click on a card that is not a control (no play, move or pick) opens it large.
    clickWhenInert: true,
    // #914: tapping an unplayable hand card opens the CardDetail surface; a peek
    // would stack a second overlay over it. Long press still opens the large preview.
    peek: unplayableReason === null && !controlled && !pickTarget && !choosing,
  });
  const sizeClass = size === "hand" ? styles.cardHand : "";
  const seatCosmetics = useSeatCosmetics(card.owner);
  const backStyle = {
    "--cardback-tex": `url(${cardbackAssetUrl(seatCosmetics.cardback)})`,
  } as CSSProperties;
  if (card.hidden) {
    return (
      <div
        role="img"
        aria-label={card.label}
        className={`${styles.card} ${styles.cardBack} ${sizeClass}`}
        style={backStyle}
        data-hidden="true"
        data-owner={card.owner}
        data-cardback={seatCosmetics.cardback}
      />
    );
  }
  if (card.facedown) {
    return (
      <div
        role="img"
        aria-label={card.label}
        title={card.label}
        className={`${styles.card} ${styles.cardBack} ${styles.facedownCard} ${sizeClass}`}
        style={backStyle}
        data-owner={card.owner}
        data-card-id={card.id}
        data-facedown="true"
        data-cardback={seatCosmetics.cardback}
        {...highlight}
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
  // #893: a card with no control of its own is a View button, reachable by Tab,
  // while the card inside keeps its role=img accessible name and state.
  const ownView = !controlled && preview !== null;
  const cardNode = (
    <div
      role="img"
      aria-label={card.label}
      title={preview === null ? card.label : undefined}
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
      data-target={targetMark}
      {...highlight}
      {...(ownView ? {} : bind)}
    >
      <CardImage
        src={card.imageUrl}
        sizes="128px"
        frameClassName={styles.cardArt}
        // The printed art already carries the name: the text name is only the no-art fallback.
        fallback={
          card.token === true ? (
            <TokenPlaceholder card={card} />
          ) : (
            <span className={styles.cardName} aria-hidden="true">
              {card.name}
            </span>
          )
        }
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
      {card.keywords.length > 0 ? (
        <span className={styles.cardKeywords} aria-hidden="true">
          {card.keywords.join(" · ")}
        </span>
      ) : null}
      {card.attachedTo != null && card.might === null ? (
        <span
          className={styles.attachedBadge}
          data-attached="true"
          title="Attached"
          aria-hidden="true"
        >
          <AttachIcon />
        </span>
      ) : null}
      {card.might !== null ? (
        <span className={styles.cardBottom} aria-hidden="true">
          <span className={styles.cardStatus}>
            {card.buffs > 0 ? <span className={styles.buff}>+{card.buffs}</span> : null}
            {(card.attachments?.length ?? 0) > 0 ? (
              <span
                className={styles.attachedBadge}
                data-attached-gear={card.attachments?.length}
                title={`Attached: ${card.attachments!.join(", ")}`}
              >
                <AttachIcon />
              </span>
            ) : null}
            {card.buffs === 0 && (card.attachments?.length ?? 0) === 0 ? <span /> : null}
          </span>
          <span
            className={`${styles.might} ${mightTone(card.might)}`}
            data-might={card.might.effective}
          >
            {card.might.effective}
          </span>
        </span>
      ) : null}
      {card.exhausted && card.type !== "rune" ? (
        // #642: turned 90°, the printed name and the Might badge read sideways;
        // this caption reads upright along the turned card's bottom edge.
        <span className={styles.exhaustedCaption} data-exhausted-caption="" aria-hidden="true">
          <span className={styles.exhaustedName}>{card.name}</span>
          {card.might !== null ? (
            <span
              className={`${styles.might} ${mightTone(card.might)}`}
              data-caption-might=""
              data-might={card.might.effective}
            >
              {card.might.effective}
            </span>
          ) : null}
        </span>
      ) : null}
      {card.stunned ? (
        <span className={styles.stunnedBadge} data-stunned-badge="" aria-hidden="true">
          <StunIcon />
          <span className={styles.stunnedLabel}>Stunned</span>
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
  );
  if (ownView) {
    return (
      <>
        <button
          type="button"
          className={styles.cardViewButton}
          aria-label={`View ${card.label}`}
          aria-haspopup="dialog"
          {...bind}
        >
          {cardNode}
        </button>
        {portal}
      </>
    );
  }
  return (
    <>
      {cardNode}
      {portal}
    </>
  );
}

/**
 * A card on the board: a toggle button when it can be Equipped (the viewer's
 * Equipment with a legal Equip activation), otherwise the unit move wrapper or
 * the bare card. A hidden card is never selectable.
 */
function BoardCard({ card, children }: { card: CardView; children: ReactNode }) {
  const play = useContext(PlayContext);
  const move = useContext(MoveContext);
  // #1166: a unit gear is a unit first: its Move is the card's control, and Equip stays
  // reachable from the Move action bar while it can still be equipped.
  if (
    !play ||
    card.hidden ||
    card.type !== "gear" ||
    !play.canEquip(card.id) ||
    (move?.canMove(card.id) ?? false)
  ) {
    return <UnitCard card={card}>{children}</UnitCard>;
  }
  const selected = play.selected === card.id;
  return (
    <CardControlContext.Provider value={true}>
      <button
        type="button"
        aria-label={`Select ${card.label}, playable`}
        aria-pressed={selected}
        className={`${styles.cardButton} ${playStyles.cardButton}`}
        data-equip-card={card.id}
        onClick={() => play.select(card.id)}
      >
        {children}
      </button>
    </CardControlContext.Provider>
  );
}

/** A board card that is already a button of its own: Equip or Move. */
function isBoardButton(
  card: CardView,
  play: ContextType<typeof PlayContext>,
  move: ContextType<typeof MoveContext>,
): boolean {
  if (card.hidden) return false;
  if (play && card.type === "gear" && play.canEquip(card.id)) return true;
  return move?.canMove(card.id) ?? false;
}

/**
 * A list of cards; `strip` scrolls horizontally inside its own band.
 * `playable` makes each card a play button (the viewer's hand and Champion Zone).
 */
export function CardList({
  cards: given,
  size,
  strip = false,
  fan = false,
  label,
  playable = size === "hand",
  stack = false,
  forceWide = false,
}: {
  readonly cards: readonly CardView[];
  readonly size?: "board" | "hand";
  readonly strip?: boolean;
  /** A hand fan: overlapping cards that always fit their band without scrolling. */
  readonly fan?: boolean;
  readonly label?: string;
  readonly playable?: boolean;
  /**
   * #683: identical units pile under a "×N" counter in a crowded row (a battlefield). Off
   * while any card of the row is something to tap: each one keeps its own target.
   * "group" (#755/#977, the Base) marks the Base row, which never piles: its copies stay
   * separate and wrap in the wide row so every one keeps its own art and target.
   */
  readonly stack?: boolean | "group";
  /** #1250: the Base has a third pile (Banishment), so 3 cards take the wide row. */
  readonly forceWide?: boolean;
}) {
  const play = useContext(PlayContext);
  const move = useContext(MoveContext);
  const ability = useContext(AbilityContext);
  const pick = usePick();
  const targeting = useTargeting();
  const tappable = given.some(
    (card) =>
      isBoardButton(card, play, move) ||
      (pick?.eligible.has(card.id) ?? false) ||
      (targeting?.eligible.has(card.id) ?? false) ||
      (!card.hidden && (ability?.optionsOf(card.id).length ?? 0) > 0),
  );
  const cards = given;
  const stacks = stack === true && !tappable ? unitStacks(cards.map(unitStackKey)) : null;
  const piled = stacks?.piled.filter(Boolean).length ?? 0;
  const edges = stacks?.piled.filter((on, i) => on && !stacks.deep[i]).length ?? 0;
  // #761/#977: the Base row of 4+ cards gets a row of its own, wrapping instead of piling.
  // #1250: fewer cards also take the wide row when the narrow band would overlap them too much.
  // #1260: 3 cards with 2+ exhausted units take the desktop wide row at full size so each
  // name and Might stay readable; phones keep the short fan (`data-wide="three"`).
  const exhaustedCount = cards.filter((card) => card.exhausted).length;
  const pilesWide = fan && stack === "group" && baseIsWide(cards.length, forceWide ? 1 : 0);
  const threeWide = fan && stack === "group" && cards.length === 3 && exhaustedCount >= 2;
  const wideMode = pilesWide ? "rows" : threeWide ? "three" : undefined;
  const className = fan ? styles.fan : strip ? styles.strip : styles.cards;
  const style = fan
    ? ({
        "--hand-count": cards.length,
        "--exhausted-count": cards.filter((card) => card.exhausted).length,
        // #683: the phone fan lays out only the cards that are not piled; the desktop rows,
        // which never pile, keep the counts above.
        "--fan-count": Math.max(cards.length - piled, 1),
        "--fan-exhausted": cards.filter(
          (card, index) => card.exhausted && !(stacks?.piled[index] ?? false),
        ).length,
        "--piled-count": edges,
      } as CSSProperties)
    : undefined;
  const arc = fan && size === "hand" ? fanSlots(cards.length) : null;
  return (
    <ul
      className={className}
      aria-label={label}
      style={style}
      tabIndex={strip ? 0 : undefined}
      data-wide={wideMode}
      data-three={threeWide ? "true" : undefined}
    >
      {cards.map((card, index) => {
        const slot = arc?.[index];
        return (
          <EquippedSlot
            unit={card}
            key={card.id}
            className={styles.cardSlot}
            data-equipped={card.equipped ? "true" : undefined}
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
            data-stacked={stacks?.piled[index] ? (stacks.deep[index] ? "deep" : "") : undefined}
          >
            <PickCard
              card={card}
              otherwise={
                playable ? (
                  <HandCard card={card} size={size}>
                    <Card card={card} size={size} />
                  </HandCard>
                ) : (
                  <AbilityCard card={card} interactive={isBoardButton(card, play, move)}>
                    <BoardCard card={card}>
                      <Card card={card} size={size} />
                    </BoardCard>
                  </AbilityCard>
                )
              }
            >
              <Card card={card} size={size} />
            </PickCard>
            {card.equipped ? <AttachedGear unit={card} /> : null}
            {(stacks?.count[index] ?? 0) > 1 ? (
              <b className={styles.unitStack} aria-hidden="true" data-unit-stack="">
                ×{stacks!.count[index]}
              </b>
            ) : null}
          </EquippedSlot>
        );
      })}
    </ul>
  );
}

function GearIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={styles.attachedIcon}
    >
      <path d="M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2" />
    </svg>
  );
}

/** One gear attached to a unit: a tag inside the unit's card, its own preview and target. */
function GearTag({ gear, unit }: { gear: CardView; unit: CardView }) {
  const highlight = useLogHighlight<HTMLSpanElement>(gear.id);
  const targetMark = useTargetMark(gear.id);
  const pick = usePick();
  const play = useContext(PlayContext);
  // The tag already sits inside a control of its own (Move, Equip, Pick): that control
  // takes the click, so the tag must not cover it with a View button (#1166).
  const controlled = useContext(CardControlContext);
  const ability = useContext(AbilityContext);
  const unitTap = useUnitTapSlot();
  // An attached gear that is a chooseObjects target or can be Equipped again keeps its
  // own button action; otherwise the tag reads the gear card (#892).
  const ownAction =
    (pick !== null && pick.eligible.has(gear.id)) ||
    (play !== null && !gear.hidden && gear.type === "gear" && play.canEquip(gear.id));
  // #1291: on touch, a tag with no action of its own gives the tap to the unit.
  const yieldsTap =
    unitTap !== null &&
    !ownAction &&
    !controlled &&
    (ability?.optionsOf(gear.id).length ?? 0) === 0;
  const { bind, portal } = useCardPreview(previewOf(gear), {
    placement: "center",
    clickToOpen: !ownAction && !controlled,
    ...(controlled ? { peek: false } : {}),
  });
  const onClick = (e: MouseEvent<HTMLElement>) => {
    // #893: a keyboard activation of the passive gear tag opens the large preview.
    if (e.detail === 0 && !ownAction) {
      bind.onClick(e);
      return;
    }
    if (!e.currentTarget.contains(e.target as Node)) {
      bind.onClick(e);
      return;
    }
    if (ownAction) {
      bind.onClick(e);
      return;
    }
    const tag = e.currentTarget.querySelector<HTMLElement>("[data-attached-to]");
    const rect = tag?.getBoundingClientRect();
    const inTag =
      rect !== undefined &&
      e.clientX >= rect.left &&
      e.clientX <= rect.right &&
      e.clientY >= rect.top &&
      e.clientY <= rect.bottom;
    if (inTag) {
      bind.onClick(e);
      return;
    }
    // The 44px touch target extends over the unit card: a click outside the visible
    // tag belongs to whatever sits underneath (Move, pick, the card's own preview).
    e.stopPropagation();
    const root = e.currentTarget;
    const hit = root.querySelector<HTMLElement>("[data-attached-hit]");
    const previous = [root.style.pointerEvents, tag?.style.pointerEvents, hit?.style.pointerEvents];
    root.style.pointerEvents = "none";
    if (tag) tag.style.pointerEvents = "none";
    if (hit) hit.style.pointerEvents = "none";
    const under = document.elementFromPoint(e.clientX, e.clientY);
    root.style.pointerEvents = previous[0]!;
    if (tag) tag.style.pointerEvents = previous[1]!;
    if (hit) hit.style.pointerEvents = previous[2]!;
    if (under !== null && under !== root) (under as HTMLElement).click();
  };
  const content = (
    <>
      <span
        role="img"
        aria-label={gear.label}
        title={gear.name}
        className={styles.attachedTag}
        data-card-id={gear.id}
        data-card-type="gear"
        data-attached-to={unit.id}
        data-target={targetMark}
        {...highlight}
      >
        <GearIcon />
        <span className={styles.attachedName}>{gear.name}</span>
      </span>
      {yieldsTap ? null : (
        <span className={styles.attachedHitArea} data-attached-hit="" aria-hidden="true" />
      )}
    </>
  );
  if (yieldsTap) {
    // The visible tag takes no pointer; keyboard and screen reader keep a View button.
    return (
      <>
        <button
          type="button"
          className={styles.attachedSrButton}
          aria-label={`View ${gear.label}`}
          aria-haspopup="dialog"
          onClick={bind.onClick}
        />
        <span
          className={`${styles.attachedHit} ${styles.attachedYield}`}
          ref={(element) => (element ? unitTap(element, bind) : undefined)}
        >
          {content}
        </span>
        {portal}
      </>
    );
  }
  if (controlled) {
    return (
      <>
        <span className={styles.attachedHit} data-controlled="true" {...bind}>
          {content}
        </span>
        {portal}
      </>
    );
  }
  if (ownAction) {
    return (
      <>
        <span className={styles.attachedHit} {...bind} onClick={onClick}>
          {content}
        </span>
        {portal}
      </>
    );
  }
  // #893: a passive gear tag is its own View button, reachable by Tab.
  return (
    <>
      <button
        type="button"
        className={`${styles.attachedHit} ${styles.attachedHitButton}`}
        aria-label={`View ${gear.label}`}
        aria-haspopup="dialog"
        data-passive="true"
        {...bind}
        onClick={onClick}
      >
        {content}
      </button>
      {portal}
    </>
  );
}

/**
 * The gear attached to a unit (#618), drawn over the unit's own card instead
 * of as loose cards. A sibling of the unit's button, so an attached gear that
 * is one of the objects to choose stays its own target, and one that can be
 * Equipped again stays selectable (#611).
 */
function AttachedGear({ unit }: { unit: CardView }) {
  return (
    <span
      className={styles.attached}
      data-attachments={unit.id}
      data-exhausted={unit.exhausted || undefined}
      data-crowded={(unit.equipped?.length ?? 0) >= 3 || undefined}
    >
      {(unit.equipped ?? []).map((gear) => (
        <PickTarget
          key={gear.id}
          id={gear.id}
          label={`${gear.label} to ${unit.name}`}
          className={styles.attachedPick}
          otherwise={
            <BoardCard card={gear}>
              <GearTag gear={gear} unit={unit} />
            </BoardCard>
          }
        >
          <GearTag gear={gear} unit={unit} />
        </PickTarget>
      ))}
    </span>
  );
}
