"use client";

import Image from "next/image";
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ContextType,
  type MouseEvent,
} from "react";
import { createPortal } from "react-dom";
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
import {
  baseIsWide,
  UNIT_STACK_EDGES,
  unitStackKey,
  unitStacks,
  type UnitStacks,
} from "./unit-stack";
import { PILE_EDGE_STEP, unitFanLayout, type UnitFanItem, type UnitFanLayout } from "./unit-fan";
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

interface FanGroups {
  readonly items: readonly UnitFanItem[];
  readonly groups: readonly (readonly number[])[];
  readonly itemOfCard: readonly number[];
  readonly cardOffset: readonly number[];
}

/** Agrupa cópias empilhadas (#683): cada pilha vira um item do leque. */
function fanGroups(cards: readonly CardView[], piled: readonly boolean[]): FanGroups {
  const items: UnitFanItem[] = [];
  const groups: number[][] = [];
  const itemOfCard: number[] = [];
  const cardOffset: number[] = [];
  cards.forEach((card, index) => {
    if (piled[index] === true && items.length > 0) {
      const itemIndex = items.length - 1;
      itemOfCard[index] = itemIndex;
      groups[itemIndex]!.push(index);
    } else {
      itemOfCard[index] = items.length;
      groups.push([index]);
      items.push({ exhausted: card.exhausted });
    }
  });
  groups.forEach((group, itemIndex) => {
    const edges = Math.min(group.length - 1, UNIT_STACK_EDGES);
    items[itemIndex] = {
      exhausted: cards[group[0]!]!.exhausted,
      ...(edges > 0 ? { pileEdges: edges } : {}),
    };
    group.forEach((cardIndex, position) => {
      cardOffset[cardIndex] = Math.min(position, UNIT_STACK_EDGES) * PILE_EDGE_STEP;
    });
  });
  return { items, groups, itemOfCard, cardOffset };
}

/**
 * #1341: mede o leque de unidades do battlefield e o dispõe pela geometria pura
 * de `unit-fan.ts`. O CSS atual só é mantido quando ele já dá uma faixa de pelo
 * menos 24px para cada unidade/pilha em todos os tamanhos; quando não dá, as
 * posições e a escala vêm daqui.
 */
function useUnitFan(
  cards: readonly CardView[],
  stacks: UnitStacks | null,
  battlefield: boolean,
  onLaidChange?: (laid: boolean) => void,
) {
  const probeRef = useRef<HTMLSpanElement>(null);
  const rowRef = useRef<HTMLUListElement>(null);
  const [state, setState] = useState<{ key: string | null; layout: UnitFanLayout | null }>({
    key: null,
    layout: null,
  });
  const cardKeys = cards.map((card) => `${card.id}:${card.exhausted ? 1 : 0}`).join("|");
  const piledKey = stacks?.piled.map((on) => (on ? "1" : "0")).join("") ?? "";
  const enabled = battlefield && cards.length > 0;
  useLayoutEffect(() => {
    const row = rowRef.current;
    const probe = probeRef.current;
    const clear = () =>
      setState((prev) =>
        prev.key === null && prev.layout === null ? prev : { key: null, layout: null },
      );
    if (!enabled || !row || !probe) {
      clear();
      return;
    }
    const piled =
      piledKey.length === cards.length
        ? [...piledKey].map((flag) => flag === "1")
        : cards.map(() => false);
    const fan = fanGroups(cards, piled);
    const side = row.closest<HTMLElement>("[data-bf-side]");
    const units = row.closest<HTMLElement>("[data-unit-row]");
    // #1396: só o leque do oponente desce a arte, para a segunda fileira caber sob o Facedown.
    const lowerArt = (on: boolean) => {
      if (units?.dataset.unitRow === "opponent") side?.toggleAttribute("data-fan-low", on);
    };

    /** Mede o leque do CSS atual (sem o nosso layout) e diz se toda faixa chega a 24px. */
    const cssSupports = (): boolean => {
      const slots = [...row.children] as HTMLElement[];
      if (slots.length !== cards.length) return false;
      const savedLaid = row.getAttribute("data-fan-laid");
      const savedRows = row.getAttribute("data-rows");
      const savedWide = row.getAttribute("data-fan-wide");
      const savedRowStyle = row.getAttribute("style");
      const savedSlotStyles = slots.map((slot) => slot.getAttribute("style"));
      if (savedLaid !== null) {
        row.removeAttribute("data-fan-laid");
        row.removeAttribute("data-rows");
        row.removeAttribute("data-fan-wide");
        row.style.removeProperty("--fan-height");
        row.style.removeProperty("--fan-card-w");
        row.style.removeProperty("--fan-card-h");
        for (const slot of slots) {
          slot.style.removeProperty("left");
          slot.style.removeProperty("top");
          slot.style.removeProperty("width");
        }
      }
      const rects = slots.map(
        (slot) =>
          slot.querySelector<HTMLElement>("[data-card-id]")?.getBoundingClientRect() ?? null,
      );
      if (savedLaid !== null) {
        row.setAttribute("data-fan-laid", savedLaid);
        if (savedRows !== null) row.setAttribute("data-rows", savedRows);
        if (savedWide !== null) row.setAttribute("data-fan-wide", savedWide);
      } else {
        row.removeAttribute("data-fan-laid");
        row.removeAttribute("data-rows");
        row.removeAttribute("data-fan-wide");
      }
      if (savedRowStyle === null) row.removeAttribute("style");
      else row.setAttribute("style", savedRowStyle);
      slots.forEach((slot, index) => {
        const style = savedSlotStyles[index] ?? null;
        if (style === null) slot.removeAttribute("style");
        else slot.setAttribute("style", style);
      });
      if (rects.some((rect) => rect === null)) return false;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const bf = side?.closest<HTMLElement>('[data-area="battlefield"]') ?? null;
      const bfRect = bf?.getBoundingClientRect() ?? null;
      const clip = {
        left: Math.max(0, bfRect?.left ?? 0),
        top: Math.max(0, bfRect?.top ?? 0),
        right: Math.min(vw, bfRect?.right ?? vw),
        bottom: Math.min(vh, bfRect?.bottom ?? vh),
      };
      for (const rect of rects) {
        const r = rect!;
        if (r.left < -0.5 || r.top < -0.5 || r.right > vw + 0.5 || r.bottom > vh + 0.5) {
          return false;
        }
      }
      const facedown =
        bf?.querySelector<HTMLElement>('[aria-label^="Facedown Zone"]')?.getBoundingClientRect() ??
        null;
      for (let g = 0; g < fan.groups.length; g++) {
        const group = fan.groups[g]!;
        const top = rects[group[group.length - 1]!]!;
        let start = Math.max(top.left, clip.left);
        let end = Math.min(top.right, clip.right);
        const next = fan.groups[g + 1];
        if (next !== undefined) {
          const nextLeft = Math.min(...next.map((index) => rects[index]!.left));
          end = Math.min(end, nextLeft);
        }
        if (
          facedown !== null &&
          top.top < facedown.bottom &&
          top.bottom > facedown.top &&
          facedown.right > start &&
          facedown.left < end
        ) {
          start = Math.max(start, facedown.right);
        }
        if (end - start < 24.5) return false;
      }
      return true;
    };

    const read = () => {
      if (!side || !units) {
        clear();
        return;
      }
      // Mede sempre com a arte no lugar de origem, para o resultado não depender dele mesmo.
      lowerArt(false);
      const probeStyle = getComputedStyle(probe);
      const cardWidth = parseFloat(probeStyle.width);
      const cardHeight = parseFloat(probeStyle.height);
      if (cardWidth <= 0 || cardHeight <= 0) {
        clear();
        return;
      }
      if (cssSupports()) {
        clear();
        return;
      }
      const cs = getComputedStyle(side);
      const sidePadTop = parseFloat(cs.paddingTop) || 0;
      const sidePadBottom = parseFloat(cs.paddingBottom) || 0;
      const sidePadLeft = parseFloat(cs.paddingLeft) || 0;
      const sidePadRight = parseFloat(cs.paddingRight) || 0;
      const sideContentWidth = side.clientWidth - sidePadLeft - sidePadRight;
      const sideContentHeight = side.clientHeight - sidePadTop - sidePadBottom;
      const unitsCs = getComputedStyle(units);
      const unitsPadLeft = parseFloat(unitsCs.paddingLeft) || 0;
      const unitsPadRight = parseFloat(unitsCs.paddingRight) || 0;
      const unitsContentWidth = units.clientWidth - unitsPadLeft - unitsPadRight;
      const landscape = window.matchMedia("(max-height: 500px) and (min-width: 640px)").matches;
      const overlay = window.matchMedia("(max-width: 480px) and (min-height: 501px)").matches;
      const rows = [...side.querySelectorAll<HTMLElement>("[data-unit-row]")];
      const sidesWithUnits = Math.max(
        1,
        rows.filter((element) => element.querySelector("li") !== null).length,
      );
      let availableHeight: number;
      if (overlay) {
        // No retrato o leque não pode cobrir o centro da arte do battlefield:
        // acima dele fica a fileira do oponente; abaixo, a sua (#1078/#1341).
        const art = side.querySelector<HTMLElement>("[data-bf-art]");
        const artRect = art?.getBoundingClientRect() ?? null;
        const sideRect = side.getBoundingClientRect();
        const artMid = artRect ? artRect.top + artRect.height / 2 : null;
        if (artMid !== null && artRect !== null && artRect.height > 0) {
          // Desconta o padding: a etiqueta de cima não é espaço de cartas.
          const ownSpace =
            units.dataset.unitRow === "you"
              ? sideRect.bottom - sidePadBottom - artMid
              : artMid - (sideRect.top + sidePadTop);
          availableHeight = Math.max(0, Math.min(sideContentHeight, ownSpace - 1));
        } else {
          availableHeight = sideContentHeight / sidesWithUnits;
        }
      } else if (landscape) {
        availableHeight = sideContentHeight;
      } else {
        const art = side.querySelector<HTMLElement>("[data-bf-art]");
        const artHeight = art?.offsetHeight ?? 0;
        availableHeight =
          sidesWithUnits > 1 ? (sideContentHeight - artHeight) / 2 : sideContentHeight - artHeight;
      }
      const art = side.querySelector<HTMLElement>("[data-bf-art]");
      const artWidth = art?.offsetWidth ?? 0;
      const normalWidth = landscape
        ? Math.max(0, Math.floor((sideContentWidth - artWidth) / 2 - 4))
        : unitsContentWidth;
      const bf = side.closest<HTMLElement>('[data-area="battlefield"]');
      const facedown = bf?.querySelector<HTMLElement>('[aria-label^="Facedown Zone"]') ?? null;
      // Quanto o Facedown avança sobre o lado, em px de layout.
      let facedownWidth = 0;
      if (landscape && facedown !== null) {
        const sideRect = side.getBoundingClientRect();
        const fdRect = facedown.getBoundingClientRect();
        const scale = side.offsetWidth > 0 ? sideRect.width / side.offsetWidth : 1;
        facedownWidth = Math.max(0, (fdRect.right - sideRect.left) / (scale > 0 ? scale : 1));
      }
      // Com um lado só, a arte encosta no lado livre (CSS de data-fan-wide) e o
      // leque fica com o resto. Aqui só entram larguras, nunca a posição da arte,
      // para a medição não realimentar o próprio layout.
      const rowsWidth = landscape
        ? sidesWithUnits === 1
          ? sideContentWidth - facedownWidth - artWidth - 8
          : sideContentWidth / 2 - 4
        : normalWidth;
      const wideValue = `${rowsWidth}px`;
      if (landscape) {
        if (units.style.getPropertyValue("--fan-wide-width") !== wideValue) {
          units.style.setProperty("--fan-wide-width", wideValue);
        }
        const facedownValue = `${facedownWidth}px`;
        if (side.style.getPropertyValue("--fan-facedown-w") !== facedownValue) {
          side.style.setProperty("--fan-facedown-w", facedownValue);
        }
      } else {
        units.style.removeProperty("--fan-wide-width");
        side.style.removeProperty("--fan-facedown-w");
      }
      // Com os dois lados, o leque do oponente começa na borda, sob o Facedown.
      const insetLeft =
        sidesWithUnits > 1 && units.dataset.unitRow === "opponent" && facedownWidth > 0
          ? Math.max(0, facedownWidth - sidePadLeft + 2)
          : 0;
      if (!(normalWidth > 0) || !(rowsWidth > 0) || !(availableHeight > 0)) {
        clear();
        return;
      }
      const input = {
        availableWidth: normalWidth,
        rowsWidth,
        availableHeight,
        cardWidth,
        cardHeight,
        items: fan.items,
        gap: 4,
        minVisible: 24.2,
        // Retrato: a segunda fileira cobre 4px da primeira para caber em 360x740.
        rowGap: overlay ? -4 : 1,
        insetLeft,
      };
      let layout = unitFanLayout(input);
      // #1396: retrato, só o oponente tem unidades e elas não cabem ao lado do Facedown.
      if (
        !layout.feasible &&
        overlay &&
        sidesWithUnits === 1 &&
        units.dataset.unitRow === "opponent" &&
        facedown !== null &&
        art !== null
      ) {
        const sideRect = side.getBoundingClientRect();
        const rowRect = row.getBoundingClientRect();
        const lowArtMid = sideRect.bottom - sidePadBottom - art.getBoundingClientRect().height / 2;
        const lower = unitFanLayout({
          ...input,
          availableHeight: lowArtMid - rowRect.top - 1,
          lowerRow: {
            extend: units.getBoundingClientRect().left + unitsPadLeft - sideRect.left - sidePadLeft,
            minTop: facedown.getBoundingClientRect().bottom - rowRect.top + 1,
          },
        });
        if (lower.feasible) {
          layout = lower;
          lowerArt(true);
        }
      }
      const key = JSON.stringify([
        layout.scale,
        layout.height,
        layout.rows.length,
        layout.feasible,
        layout.wide,
        layout.placements.map((p) => [p.left, p.top, p.width, p.visualWidth, p.topVisible, p.row]),
      ]);
      setState((prev) => (prev.key === key ? prev : { key, layout }));
    };
    read();
    if (typeof ResizeObserver === "undefined") return () => lowerArt(false);
    // Só o contêiner e o probe: mexer no leque durante a medição (data-fan-wide)
    // não pode realimentar o observador e alternar layout/medição sem fim (#1341).
    const observer = new ResizeObserver(read);
    observer.observe(probe);
    if (side) observer.observe(side);
    const bf = side?.closest<HTMLElement>('[data-area="battlefield"]');
    const facedown = bf?.querySelector<HTMLElement>('[aria-label^="Facedown Zone"]');
    if (facedown) observer.observe(facedown);
    return () => {
      observer.disconnect();
      lowerArt(false);
    };
  }, [enabled, cards, cardKeys, piledKey]);
  const laid = state.layout !== null;
  useEffect(() => {
    onLaidChange?.(laid);
  }, [laid, onLaidChange]);
  return { probeRef, rowRef, layout: state.layout };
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
  onFanLaidChange,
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
  /** #1341: avisa a Battlefield quando o leque medido assumiu o lugar do CSS. */
  readonly onFanLaidChange?: (laid: boolean) => void;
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
  const battlefieldFan = fan && stack === true && !playable;
  const fanShape = fanGroups(cards, stacks?.piled ?? cards.map(() => false));
  const {
    probeRef,
    rowRef,
    layout: fanLayout,
  } = useUnitFan(cards, stacks, battlefieldFan, onFanLaidChange);
  const laid =
    battlefieldFan &&
    fanLayout !== null &&
    fanLayout.placements.length === fanShape.items.length &&
    fanShape.items.length > 0;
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
        ...(laid
          ? ({
              "--fan-height": `${fanLayout.height}px`,
              "--fan-card-w": `${fanLayout.cardWidth}px`,
              "--fan-card-h": `${fanLayout.cardHeight}px`,
            } as CSSProperties)
          : {}),
      } as CSSProperties)
    : undefined;
  const arc = fan && size === "hand" ? fanSlots(cards.length) : null;
  return (
    <>
      {fan && stack === true ? (
        <span ref={probeRef} className={styles.unitProbe} aria-hidden="true" />
      ) : null}
      <ul
        ref={rowRef}
        className={className}
        aria-label={label}
        style={style}
        tabIndex={strip ? 0 : undefined}
        data-wide={wideMode}
        data-three={threeWide ? "true" : undefined}
        data-fan-laid={laid ? "true" : undefined}
        data-rows={laid && fanLayout.rows.length > 1 ? "2" : undefined}
        data-fan-wide={laid && fanLayout.wide ? "true" : undefined}
      >
        {cards.map((card, index) => {
          const slot = arc?.[index];
          const itemIndex = fanShape.itemOfCard[index] ?? index;
          const place = laid ? fanLayout.placements[itemIndex] : undefined;
          return (
            <EquippedSlot
              unit={card}
              key={card.id}
              className={styles.cardSlot}
              data-equipped={card.equipped ? "true" : undefined}
              style={{
                ...(slot === undefined
                  ? undefined
                  : ({
                      "--fan-angle": `${slot.angle}deg`,
                      "--fan-drop": `${slot.drop}px`,
                    } as CSSProperties)),
                ...(place === undefined
                  ? undefined
                  : ({
                      left: `${place.left + (fanShape.cardOffset[index] ?? 0)}px`,
                      top: `${place.top}px`,
                      width: `${place.visualWidth}px`,
                    } as CSSProperties)),
              }}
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
    </>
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

/** #1342: a partir de quantos Equipment o leque vira uma etiqueta única. */
export const EQUIPMENT_LIST_MIN = 4;

/** One Equipment inside the opened list: its own preview, or its own target while a decision asks. */
function EquipmentRow({ gear, unit }: { gear: CardView; unit: CardView }) {
  const highlight = useLogHighlight<HTMLButtonElement>(gear.id);
  const targetMark = useTargetMark(gear.id);
  const pick = usePick();
  const eligible = pick !== null && pick.eligible.has(gear.id);
  const { bind, portal } = useCardPreview(previewOf(gear), {
    placement: "center",
    clickToOpen: true,
    peek: false,
  });
  const content = (
    <span className={styles.attachedRowInner} data-gear-row={gear.id}>
      <GearIcon />
      <span className={styles.attachedRowName}>{gear.name}</span>
    </span>
  );
  if (eligible) {
    return (
      <li className={styles.attachedListRow}>
        <PickTarget
          id={gear.id}
          label={`${gear.label} to ${unit.name}`}
          className={styles.attachedRowPick}
          otherwise={null}
        >
          {content}
        </PickTarget>
      </li>
    );
  }
  return (
    <li className={styles.attachedListRow}>
      <button
        type="button"
        className={styles.attachedRowButton}
        aria-label={`View ${gear.label}`}
        aria-haspopup="dialog"
        data-card-id={gear.id}
        data-card-type="gear"
        data-attached-to={unit.id}
        data-target={targetMark}
        {...highlight}
        {...bind}
      >
        {content}
      </button>
      {portal}
    </li>
  );
}

/** The opened list of a unit with 4+ Equipment (#1342), a floating dialog beside the unit. */
function EquipmentList({
  unit,
  gears,
  anchorRef,
  onClose,
}: {
  readonly unit: CardView;
  readonly gears: readonly CardView[];
  readonly anchorRef: { readonly current: HTMLElement | null };
  readonly onClose: (restoreFocus: boolean) => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{
    left: number;
    top: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  useLayoutEffect(() => {
    const place = () => {
      const panel = panelRef.current;
      const anchor = anchorRef.current;
      if (!panel || !anchor) return;
      const slot = anchor.closest("li")?.getBoundingClientRect() ?? anchor.getBoundingClientRect();
      const decisionEl = document.querySelector<HTMLElement>('[data-testid="decision"]');
      const decisionRect =
        decisionEl !== null &&
        (decisionEl.offsetWidth > 0 || decisionEl.offsetHeight > 0) &&
        decisionEl.getBoundingClientRect().width > 0
          ? decisionEl.getBoundingClientRect()
          : null;
      const obstacles = [slot, ...(decisionRect === null ? [] : [decisionRect])];
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const margin = 8;
      const gap = 8;
      const topLimit = Math.min(...obstacles.map((rect) => rect.top)) - gap;
      const bottomLimit = Math.max(...obstacles.map((rect) => rect.bottom)) + gap;
      const leftLimit = Math.min(...obstacles.map((rect) => rect.left)) - gap;
      const rightLimit = Math.max(...obstacles.map((rect) => rect.right)) + gap;
      const desiredWidth = Math.min(220, vw - 2 * margin);
      const naturalHeight = panel.scrollHeight;
      const clamp = (value: number, low: number, high: number) =>
        Math.min(Math.max(low, value), Math.max(low, high));
      const bands = [
        {
          side: "top" as const,
          left: margin,
          top: margin,
          width: vw - 2 * margin,
          availH: topLimit - margin,
          availW: vw - 2 * margin,
        },
        {
          side: "bottom" as const,
          left: margin,
          top: bottomLimit,
          width: vw - 2 * margin,
          availH: vh - margin - bottomLimit,
          availW: vw - 2 * margin,
        },
        {
          side: "left" as const,
          left: margin,
          top: margin,
          width: leftLimit - margin,
          availH: vh - 2 * margin,
          availW: leftLimit - margin,
        },
        {
          side: "right" as const,
          left: rightLimit,
          top: margin,
          width: vw - margin - rightLimit,
          availH: vh - 2 * margin,
          availW: vw - margin - rightLimit,
        },
      ].filter((band) => band.availH > 24 && band.availW > 80);
      const ranked = bands
        .map((band) => {
          const width = Math.min(desiredWidth, band.availW);
          const maxHeight = Math.min(naturalHeight, band.availH);
          const full = naturalHeight <= band.availH + 1 && desiredWidth <= band.availW + 1;
          return { ...band, width, maxHeight, score: (full ? 1_000_000 : 0) + width * maxHeight };
        })
        .sort((a, b) => b.score - a.score);
      const chosen = ranked[0];
      let next: { left: number; top: number; width: number; maxHeight: number };
      if (chosen === undefined) {
        next = {
          left: margin,
          top: margin,
          width: desiredWidth,
          maxHeight: Math.min(naturalHeight, vh - 2 * margin),
        };
      } else if (chosen.side === "top") {
        next = {
          left: clamp(
            slot.left + slot.width / 2 - chosen.width / 2,
            chosen.left,
            chosen.left + chosen.availW - chosen.width,
          ),
          top: Math.max(margin, chosen.top + chosen.availH - chosen.maxHeight),
          width: chosen.width,
          maxHeight: chosen.maxHeight,
        };
      } else if (chosen.side === "bottom") {
        next = {
          left: clamp(
            slot.left + slot.width / 2 - chosen.width / 2,
            chosen.left,
            chosen.left + chosen.availW - chosen.width,
          ),
          top: chosen.top,
          width: chosen.width,
          maxHeight: chosen.maxHeight,
        };
      } else if (chosen.side === "left") {
        next = {
          left: chosen.left + chosen.availW - chosen.width,
          top: clamp(
            slot.top + slot.height / 2 - chosen.maxHeight / 2,
            margin,
            vh - margin - chosen.maxHeight,
          ),
          width: chosen.width,
          maxHeight: chosen.maxHeight,
        };
      } else {
        next = {
          left: chosen.left,
          top: clamp(
            slot.top + slot.height / 2 - chosen.maxHeight / 2,
            margin,
            vh - margin - chosen.maxHeight,
          ),
          width: chosen.width,
          maxHeight: chosen.maxHeight,
        };
      }
      setPosition((prev) =>
        prev !== null &&
        prev.left === next.left &&
        prev.top === next.top &&
        prev.width === next.width &&
        prev.maxHeight === next.maxHeight
          ? prev
          : next,
      );
    };
    place();
    window.addEventListener("resize", place);
    const decisionEl = document.querySelector<HTMLElement>('[data-testid="decision"]');
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => place());
    observer?.observe(document.documentElement);
    if (decisionEl) observer?.observe(decisionEl);
    const slot = anchorRef.current?.closest("li");
    if (slot) observer?.observe(slot);
    return () => {
      window.removeEventListener("resize", place);
      observer?.disconnect();
    };
  }, [anchorRef, gears.length]);
  useEffect(() => {
    const onDown = (e: Event) => {
      const target = e.target as Node | null;
      if (panelRef.current?.contains(target ?? null)) return;
      if (anchorRef.current?.contains(target ?? null)) return;
      if (
        document.querySelector(
          '[data-testid="card-preview"][data-mode="dialog"], [data-testid="card-preview"][data-mode="touch"]',
        ) !== null
      ) {
        return;
      }
      onClose(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (
        document.querySelector(
          '[data-testid="card-preview"][data-mode="dialog"], [data-testid="card-preview"][data-mode="touch"]',
        ) !== null
      ) {
        return;
      }
      onClose(true);
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [anchorRef, onClose]);
  useEffect(() => {
    if (position === null) return;
    const focus = () => {
      const panel = panelRef.current;
      const row = panel
        ?.querySelector<HTMLElement>("[data-gear-row]")
        ?.closest<HTMLElement>("button");
      row?.focus({ preventScroll: true });
    };
    const id = setTimeout(focus, 0);
    return () => clearTimeout(id);
  }, [position]);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      ref={panelRef}
      className={styles.attachedList}
      role="dialog"
      aria-label={`${unit.name} Equipment`}
      data-attached-list=""
      style={
        position === null
          ? { visibility: "hidden", left: 0, top: 0 }
          : {
              left: position.left,
              top: position.top,
              width: position.width,
              maxHeight: position.maxHeight,
            }
      }
    >
      <div className={styles.attachedListTop}>
        <span className={styles.attachedListTitle}>Equipment</span>
        <button
          type="button"
          className={styles.attachedListClose}
          aria-label="Close Equipment list"
          onClick={() => onClose(true)}
        >
          Close
        </button>
      </div>
      <ul className={styles.attachedListItems}>
        {gears.map((gear) => (
          <EquipmentRow key={gear.id} gear={gear} unit={unit} />
        ))}
      </ul>
    </div>,
    document.body,
  );
}

/**
 * The gear attached to a unit (#618), drawn over the unit's own card instead
 * of as loose cards. A sibling of the unit's button, so an attached gear that
 * is one of the objects to choose stays its own target, and one that can be
 * Equipped again stays selectable (#611).
 *
 * #1342: with 4+ Equipment a single tag opens the list; each Equipment keeps its
 * own preview (tap and keyboard) and stays a target when a decision asks for it.
 * Tapping the unit itself stays the unit's own action (#1291).
 */
function AttachedGear({ unit }: { unit: CardView }) {
  const gears = unit.equipped ?? [];
  const pick = usePick();
  const targeting = useTargeting();
  const [open, setOpen] = useState(false);
  const summaryRef = useRef<HTMLButtonElement>(null);
  if (gears.length < EQUIPMENT_LIST_MIN) {
    return (
      <span
        className={styles.attached}
        data-attachments={unit.id}
        data-exhausted={unit.exhausted || undefined}
        data-crowded={gears.length >= 3 || undefined}
      >
        {gears.map((gear) => (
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
  const pickOnTable = pick !== null && pick.onTable;
  const marked = gears.some(
    (gear) =>
      (pickOnTable && pick.eligible.has(gear.id)) || (targeting?.eligible.has(gear.id) ?? false),
  );
  const close = (restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) summaryRef.current?.focus({ preventScroll: true });
  };
  return (
    <>
      <span
        className={styles.attached}
        data-attachments={unit.id}
        data-exhausted={unit.exhausted || undefined}
        data-collapsed="true"
      >
        <button
          ref={summaryRef}
          type="button"
          className={styles.attachedSummary}
          data-equipment-summary=""
          aria-label={`${gears.length} Equipment`}
          aria-haspopup="dialog"
          aria-expanded={open}
          data-target={marked ? "target" : undefined}
          data-pick={marked ? "eligible" : undefined}
          onClick={() => setOpen((value) => !value)}
        >
          <GearIcon />
          <span className={styles.attachedSummaryText}>
            <span className={styles.attachedCount}>{gears.length}</span>
            <span className={styles.attachedWord}> Equipment</span>
          </span>
        </button>
      </span>
      {open ? (
        <EquipmentList unit={unit} gears={gears} anchorRef={summaryRef} onClose={close} />
      ) : null}
    </>
  );
}
