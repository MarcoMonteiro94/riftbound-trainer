"use client";

import { useContext, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { PlayerView, RuneView } from "@/lib/sim/client";
import { DOMAINS, type ResourceRestriction } from "@/lib/sim/engine";
import { CardImage, DomainGlyph } from "@/components/cards";
import { useLogHighlight } from "./highlight";
import { RuneContext, type RuneAbility, type RuneInteraction } from "./rune-interaction";
import { PickTarget, usePick, useTargetMark } from "./pick-interaction";
import { Pile } from "./Pile";
import {
  RUNE_SPREAD_STEP,
  runeReach,
  runeRowLayout,
  runeSpreadReach,
  type RuneRowLayout,
} from "./rune-row";
import pileStyles from "./pile.module.css";
import styles from "./table.module.css";

const titleCase = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Gap between runes while the row has room, in px. */
const RUNE_GAP = 4;

/** Two stacked touch targets (Exhaust on top, Recycle at the bottom) need this card height. */
const TWO_RUNE_TARGETS = 2 * 44;

/**
 * Lays the row out from its measured width and card size (#539): side by side with a gap
 * while it fits, then one regular overlap step, never past the row. Null until measured;
 * the CSS keeps a plain flex row meanwhile.
 */
function useRuneRow(
  ids: string,
  exhausted: readonly boolean[],
  spread: boolean,
  stack: boolean,
  paying: boolean,
) {
  const ref = useRef<HTMLUListElement>(null);
  const [measure, setMeasure] = useState<{
    available: number;
    w: number;
    h: number;
    minStep: number;
    own: number;
  } | null>(null);
  const turned = exhausted.map((flag) => (flag ? "1" : "0")).join("");
  useLayoutEffect(() => {
    const row = ref.current;
    if (!row) return;
    // #640: while a choice offers these runes, the row grows over the Base beside it.
    // #977: a wide Base sits in its own row above (or below) the runes, so the spread then
    // uses the free width of the player row beside the runes instead of the Base's span.
    const area = spread ? row.closest("[data-area]") : null;
    const base = area?.querySelector<HTMLElement>(`.${styles.baseColumn}`) ?? null;
    const playerRow = area?.querySelector<HTMLElement>(`.${styles.playerRow}`) ?? null;
    const read = () => {
      const card = row.querySelector<HTMLElement>("[data-rune-card]");
      if (!card) return;
      // #1336: no portrait phone o .runeRow vira display: contents; mede a área das runas
      // (que tem caixa) para a linha que rola poder avançar sobre a Base.
      const parent = row.parentElement;
      const frame = paying
        ? parent !== null && getComputedStyle(parent).display === "contents"
          ? (row.closest<HTMLElement>(`.${styles.areaRunes}`) ?? row)
          : (parent ?? row)
        : row;
      // clientWidth rounds a fractional width up; floor the computed one so the row never
      // passes its edge by a subpixel.
      const own = Math.floor(parseFloat(getComputedStyle(frame).width));
      const rowBox = frame.getBoundingClientRect();
      const baseBox = base?.getBoundingClientRect();
      const lineBox = playerRow?.getBoundingClientRect();
      // The rects are on screen and the board may be scaled (#642): back to layout px.
      const scale = frame.offsetWidth > 0 ? rowBox.width / frame.offsetWidth : 1;
      const fromBase = runeReach(
        { start: rowBox.left, end: rowBox.right },
        baseBox ? { start: baseBox.left, end: baseBox.right } : null,
      );
      const fromRow =
        fromBase > 0 || !lineBox
          ? 0
          : rowBox.left + rowBox.width / 2 < lineBox.left + lineBox.width / 2
            ? lineBox.right - rowBox.right
            : rowBox.left - lineBox.left;
      const reach = (fromBase > 0 ? fromBase : Math.max(0, fromRow)) / (scale > 0 ? scale : 1);
      const w = card.offsetWidth;
      const h = card.offsetHeight;
      const cards = {
        cardWidth: w,
        cardHeight: h,
        gap: RUNE_GAP,
        exhausted: [...turned].map((flag) => flag === "1"),
      };
      const label = row.querySelector<HTMLElement>("[data-recycle-label]");
      const labelWidth = label
        ? Math.ceil(label.getBoundingClientRect().width / (scale > 0 ? scale : 1))
        : 0;
      const stackedTargets = paying && h >= TWO_RUNE_TARGETS;
      const minStep = Math.max(RUNE_SPREAD_STEP, labelWidth);
      // #642: only as far over the Base as a pointer-sized step needs, so the Base stays readable.
      // #1336: desktop with two stacked targets keeps the overlapping row with a step of at
      // least RUNE_SPREAD_STEP / the label width; the phone pairs scroll and use all the space.
      const extra = !paying
        ? runeSpreadReach(own, Math.floor(reach), cards)
        : stackedTargets
          ? runeSpreadReach(own, Math.max(0, Math.floor(reach)), cards, minStep)
          : Math.max(0, Math.floor(reach));
      const available = own + extra;
      const next = {
        available,
        w,
        h,
        minStep: stackedTargets ? minStep : 0,
        own,
      };
      setMeasure((prev) =>
        prev &&
        prev.available === next.available &&
        prev.w === next.w &&
        prev.h === next.h &&
        prev.minStep === next.minStep &&
        prev.own === next.own
          ? prev
          : next,
      );
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    // The card size follows the board's scale, which can change while the row keeps its width.
    observer.observe(row);
    if (paying && row.parentElement) observer.observe(row.parentElement);
    const card = row.querySelector("[data-rune-card]");
    if (card) observer.observe(card);
    if (base) observer.observe(base);
    if (playerRow) observer.observe(playerRow);
    return () => observer.disconnect();
  }, [ids, spread, turned, paying]);
  const stackedTargets = paying && measure !== null && measure.h >= TWO_RUNE_TARGETS;
  const layout: RuneRowLayout | null =
    measure && measure.w > 0
      ? runeRowLayout({
          available: measure.available,
          cardWidth: measure.w,
          cardHeight: measure.h,
          gap: RUNE_GAP,
          exhausted,
          stack,
          ...(stackedTargets ? { minStep: measure.minStep } : {}),
        })
      : null;
  return {
    ref,
    layout,
    available: measure?.available ?? null,
    own: measure?.own ?? null,
    cardHeight: measure?.h ?? null,
  };
}

/** The narrowest strip that still holds a legible domain badge; under it the badges would pile up. */
const MARK_MIN = 7;

function covered(layout: RuneRowLayout | null, index: number): boolean {
  return layout !== null && layout.visible[index]! < layout.widths[index]!;
}

const POOL_NOTE = "The Rune Pool empties at the end of the Draw Phase and at the end of the turn.";

const RESTRICTION_LABELS: Readonly<Record<ResourceRestriction, string>> = {
  spells: "Spells only",
  gearOrGearAbilities: "Gear or gear abilities only",
  unitsOrUnitAbilities: "Units or unit abilities only",
  unitsOrGear: "Units or gear only",
  showdowns: "Showdowns only",
};

function RuneArt({ rune }: { readonly rune: RuneView }) {
  if (rune.imageUrl) {
    return (
      <CardImage
        src={rune.imageUrl}
        sizes="128px"
        frameClassName={styles.runeArt}
        fallback={<RuneFallback rune={rune} />}
      />
    );
  }
  return <RuneFallback rune={rune} />;
}

function RuneFallback({ rune }: { readonly rune: RuneView }) {
  const label = rune.domain ? titleCase(rune.domain).slice(0, 1) : "R";
  return <span className={styles.runeFallback}>{label}</span>;
}

/** The Rune Deck pile at the outer edge, then the runes at the Base (ready and exhausted) and the Rune Pool. */
export function RuneArea({ player }: { readonly player: PlayerView }) {
  const { runes, pool, runeDeckCard } = player;
  const interaction = useContext(RuneContext);
  const mine = player.isViewer ? interaction : null;
  // A choice of runes on the table (#533) takes the tap: no Exhaust or Recycle meanwhile.
  const pick = usePick();
  const ready = runes.filter((rune) => !rune.exhausted).length;
  // #640: a choice of these runes spreads the row over the Base (dimmed meanwhile), so every
  // rune keeps a strip a finger wide; not while a card at the Base is a candidate too.
  const spread =
    pick !== null &&
    pick.onTable &&
    runes.some((rune) => pick.eligible.has(rune.id)) &&
    !player.base.some((card) => pick.eligible.has(card.id));
  // #683: a full row piles its exhausted runes, except while the runes are being chosen
  // (a pick or a payment), when each one keeps a strip of its own to tap.
  const stack =
    !runes.some((rune) => pick?.eligible.has(rune.id) ?? false) && (mine?.picked ?? null) === null;
  // #1336: choosing the runes for a payment keeps each rune's strip and places Recycle
  // inside the bottom of that strip when the card is tall enough for two 44px targets;
  // on phones the card is too low, so each rune pairs its card with Recycle and scrolls.
  const paying = (mine?.picked ?? null) !== null;
  const {
    ref: rowRef,
    layout,
    available,
    own,
    cardHeight,
  } = useRuneRow(
    runes.map((rune) => rune.id).join(" "),
    runes.map((rune) => rune.exhausted),
    spread || paying,
    stack,
    paying,
  );
  const payingLayout: "stacked" | "scroll" | undefined = !paying
    ? undefined
    : cardHeight !== null && cardHeight >= TWO_RUNE_TARGETS
      ? "stacked"
      : "scroll";
  const laid = payingLayout === "scroll" ? null : layout;
  const payingWidth =
    paying && available !== null && own !== null && Number.isFinite(available)
      ? payingLayout === "stacked"
        ? Math.min(available, Math.max(own, layout?.width ?? 0))
        : available
      : null;
  // The opponent's row runs from their Rune Deck on the right (the band is turned 180°).
  const edge = player.isViewer ? "left" : "right";
  const power = DOMAINS.filter((domain) => pool.power[domain] > 0).map(
    (domain) => `${pool.power[domain]} ${titleCase(domain)}`,
  );
  if (pool.universal > 0) power.push(`${pool.universal} Universal`);
  const restricted = (pool.restricted ?? []).some(
    (entry) =>
      entry.energy > 0 ||
      entry.universal > 0 ||
      DOMAINS.some((domain) => (entry.power[domain] ?? 0) > 0),
  );
  // Energy/Power shows only while there is something in the pool or a payment is being chosen.
  const poolShown =
    pool.energy > 0 || power.length > 0 || restricted || (mine?.picked ?? null) !== null;
  return (
    <section
      aria-label={`${player.title}: Runes`}
      className={`${styles.zone} ${styles.areaRunes}`}
      data-spread={spread || paying || undefined}
      data-paying={paying || undefined}
      data-paying-layout={payingLayout}
    >
      <Pile
        kind="rune-deck"
        owner={player.title}
        zone="Rune Deck"
        count={player.runeDeckCount}
        flipped={!player.isViewer}
        face={
          runeDeckCard ? (
            <CardImage
              src={runeDeckCard.imageUrl}
              sizes="128px"
              frameClassName={pileStyles.art}
              fallback={<span className={styles.runeFallback}>R</span>}
            />
          ) : undefined
        }
      />
      <h3 className={styles.zoneLabel}>
        Runes
        <span className={styles.zoneCount}>
          {" "}
          · {ready} ready · {runes.length - ready} exhausted
        </span>
      </h3>
      <div className={styles.runeRow}>
        {runes.length === 0 ? (
          <p className={styles.empty}>No runes</p>
        ) : (
          <ul
            ref={rowRef}
            className={styles.runes}
            data-laid={laid ? "true" : undefined}
            data-step={laid?.step ?? undefined}
            data-paying={paying || undefined}
            data-paying-layout={payingLayout}
            style={
              {
                "--rune-count": runes.length,
                ...(payingWidth !== null ? { "--rune-paying-width": `${payingWidth}px` } : {}),
              } as CSSProperties
            }
          >
            {runes.map((rune, index) => (
              <li
                key={rune.id}
                data-rune-id={rune.id}
                data-exhausted={rune.exhausted || undefined}
                data-covered={(laid && covered(laid, index)) || undefined}
                data-stacked={laid?.stackedWith[index] || undefined}
                data-marked={
                  (laid &&
                    covered(laid, index) &&
                    !laid.stackedWith[index] &&
                    laid.visible[index]! >= MARK_MIN) ||
                  undefined
                }
                className={mine ? styles.runeSlot : undefined}
                style={
                  laid
                    ? ({
                        [edge]: `${laid.offsets[index]}px`,
                        "--rune-visible": `${laid.visible[index]}px`,
                      } as CSSProperties)
                    : undefined
                }
              >
                {rune.domain ? (
                  <span className={styles.runeMark} aria-hidden="true">
                    <DomainGlyph domain={rune.domain} />
                  </span>
                ) : null}
                {(layout?.stackCount[index] ?? 0) > 1 ? (
                  <b className={styles.runeStack} aria-hidden="true" data-rune-stack="">
                    ×{layout!.stackCount[index]}
                  </b>
                ) : null}
                {pick?.eligible.has(rune.id) ? (
                  <PickTarget
                    id={rune.id}
                    label={rune.label}
                    className={styles.runeButton}
                    otherwise={null}
                  >
                    <RuneDot rune={rune} />
                  </PickTarget>
                ) : pick === null && mine && paying ? (
                  <>
                    <RuneButton rune={rune} ability="exhaust" interaction={mine} />
                    {mine.canActivate(rune.id, "recycle") ? (
                      <RuneButton rune={rune} ability="recycle" interaction={mine} />
                    ) : null}
                  </>
                ) : pick === null && mine && mine.canActivate(rune.id, "exhaust") ? (
                  <RuneButton rune={rune} ability="exhaust" interaction={mine} />
                ) : (
                  <RuneDot rune={rune} />
                )}
              </li>
            ))}
          </ul>
        )}
        <p
          className={poolShown ? styles.pool : styles.srOnly}
          role="group"
          aria-label={`${player.title}: Rune Pool`}
          title={POOL_NOTE}
          data-shown={poolShown}
        >
          <span>
            Energy <b>{pool.energy}</b>
          </span>
          <span>
            Power <b>{power.length > 0 ? power.join(", ") : 0}</b>
          </span>
          {(pool.restricted ?? []).map((entry, index) => {
            const amounts: string[] = [];
            if (entry.energy > 0) amounts.push(`Energy ${entry.energy}`);
            for (const domain of DOMAINS) {
              const count = entry.power[domain] ?? 0;
              if (count > 0) amounts.push(`${count} ${titleCase(domain)}`);
            }
            if (entry.universal > 0) amounts.push(`${entry.universal} Universal`);
            if (amounts.length === 0) return null;
            return (
              <span key={`${entry.only}-${index}`} data-restricted={entry.only}>
                {RESTRICTION_LABELS[entry.only]}: <b>{amounts.join(", ")}</b>
              </span>
            );
          })}
        </p>
      </div>
    </section>
  );
}

function RuneDot({ rune }: { readonly rune: RuneView }) {
  const highlight = useLogHighlight<HTMLSpanElement>(rune.id);
  const mark = useTargetMark(rune.id);
  return (
    <span
      data-card-id={rune.id}
      data-rune-card=""
      data-target={mark}
      role="img"
      aria-label={rune.label}
      title={rune.label}
      className={`${styles.rune} ${rune.exhausted ? styles.runeExhausted : styles.runeReady}`}
      style={
        {
          "--rune-tone": rune.domain ? `var(--color-domain-${rune.domain})` : "var(--color-fill-2)",
        } as CSSProperties
      }
      {...highlight}
    >
      <RuneArt rune={rune} />
    </span>
  );
}

/** Exhaust (Energy) or Recycle (Power): a toggle while choosing a payment, an action otherwise. */
function RuneButton({
  rune,
  ability,
  interaction,
}: {
  readonly rune: RuneView;
  readonly ability: RuneAbility;
  readonly interaction: RuneInteraction;
}) {
  const { picked } = interaction;
  const verb = ability === "exhaust" ? "Exhaust" : "Recycle";
  const available = interaction.canActivate(rune.id, ability);
  const pressed = picked?.some((p) => p.runeId === rune.id && p.ability === ability);
  return (
    <button
      type="button"
      className={`${styles.runeButton}${ability === "recycle" ? ` ${styles.recycleButton}` : ""}`}
      aria-label={`${verb} ${rune.label}`}
      aria-pressed={picked ? pressed : undefined}
      title={ability === "exhaust" ? "Exhaust: add 1 Energy" : "Recycle: add 1 Power"}
      disabled={!available}
      onClick={() =>
        picked ? interaction.toggle(rune.id, ability) : interaction.activate(rune.id, ability)
      }
    >
      {ability === "exhaust" ? (
        <RuneDot rune={rune} />
      ) : (
        <span className={styles.recycleLabel} data-recycle-label="">
          Recycle
        </span>
      )}
    </button>
  );
}
