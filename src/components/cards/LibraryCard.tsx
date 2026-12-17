"use client";

import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { cardRulesSupport, cardSlug, setLabel, type CatalogCard } from "@/lib/sim/cards";
import { CardImage } from "./CardImage";
import { useCardPreview } from "./CardPreview";
import { DomainGlyph, MightGlyph, RainbowGlyph } from "./glyphs";
import styles from "./library-card.module.css";
import { SUPPORT_READY, SUPPORT_MISSING } from "./support-labels";

const TYPE_NAMES: Record<CatalogCard["type"], string> = {
  unit: "Unit",
  gear: "Gear",
  spell: "Spell",
  rune: "Rune",
  battlefield: "Battlefield",
  legend: "Legend",
};

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const SIZES = "(max-width: 719px) 46vw, (max-width: 979px) 24vw, (max-width: 1179px) 19vw, 16vw";

export interface LibraryCardProps {
  readonly card: CatalogCard;
  /** Above-the-fold LCP art: eager/high priority with a preload; the rest lazy. */
  readonly priority?: boolean;
  /** Dialog-only actions under the rules text (the library offers "Add to deck…"). */
  readonly previewActions?: ReactNode;
  /** Other variants of the same token that share this tile (#667); empty for ordinary cards. */
  readonly variants?: readonly string[];
}

/**
 * One card in the art-first library grid: the official art is the tile, with
 * only the short facts below it (name, type, set, cost, domains, Might).
 * Rules text lives in the large preview, opened by hover, click/tap or long press.
 */
export function LibraryCard({
  card,
  priority = false,
  previewActions,
  variants = [],
}: LibraryCardProps) {
  const href = `/cards/${cardSlug(card.name)}`;
  const tone = card.domains[0] ? `var(--color-domain-${card.domains[0]})` : "var(--color-border)";
  const typeLine = [card.supertype && capitalize(card.supertype), TYPE_NAMES[card.type]]
    .filter(Boolean)
    .join(" ");
  const sets = [...new Set(card.prints.map((p) => setLabel(p.set)))];
  const ready = cardRulesSupport(card);
  const { bind, portal } = useCardPreview(
    {
      name: card.name,
      typeLine,
      imageUrl: card.imageUrl,
      rulesText: card.rulesText,
      landscape: card.type === "battlefield",
    },
    {
      clickToOpen: true,
      actions: (
        <>
          <Link href={href} className={styles.detailLink} data-testid="open-details">
            Open full details
          </Link>
          {previewActions}
        </>
      ),
    },
  );

  return (
    <article
      className={styles.card}
      style={{ "--tile-tone": tone } as CSSProperties}
      data-testid="card-tile"
      data-card-name={card.name}
      data-card-type={card.type}
      data-card-domains={card.domains.join(" ")}
      data-card-cost={card.energyCost ?? ""}
      data-rules-support={ready ? "ready" : "none"}
    >
      <button
        type="button"
        className={styles.artButton}
        aria-label={`Preview ${card.name}`}
        {...bind}
      >
        <CardImage
          src={card.imageUrl}
          sizes={SIZES}
          priority={priority}
          landscape={card.type === "battlefield"}
          frameClassName={card.type === "battlefield" ? styles.artWide : styles.artFrame}
          fallback={
            <span className={styles.artFallback} data-testid="card-art-fallback" aria-hidden="true">
              <span className={styles.fallbackType}>{TYPE_NAMES[card.type]}</span>
            </span>
          }
        />
        {card.energyCost !== null && (
          <span
            className={styles.cost}
            data-testid="card-cost"
            aria-label={`Cost: ${card.energyCost} Energy${card.powerCount ? `, ${card.powerCount} Power` : ""}`}
          >
            <span aria-hidden="true">{card.energyCost}</span>
            {card.powerCount > 0 && (
              <span className={styles.power} aria-hidden="true">
                {Array.from({ length: card.powerCount }, (_, i) =>
                  card.domains[0] ? (
                    <DomainGlyph key={i} domain={card.domains[0]} />
                  ) : (
                    <RainbowGlyph key={i} />
                  ),
                )}
              </span>
            )}
          </span>
        )}
      </button>
      {portal}
      <div className={styles.body}>
        <h3 className={styles.name}>
          <Link href={href} className={styles.nameLink} data-testid="card-link">
            {card.name}
          </Link>
        </h3>
        <p className={styles.facts}>
          <span className={styles.type} data-testid="card-type">
            {typeLine}
          </span>
          <span className={styles.sets} data-testid="card-sets" title={sets.join(" · ")}>
            {sets.join(" · ")}
          </span>
        </p>
        {(card.domains.length > 0 || card.might !== null) && (
          <div className={styles.metaRow}>
            {card.domains.length > 0 && (
              <ul className={styles.chips} aria-label="Domains">
                {card.domains.map((d) => (
                  <li
                    key={d}
                    className={styles.domain}
                    style={{ "--chip-tone": `var(--color-domain-${d})` } as CSSProperties}
                  >
                    <DomainGlyph domain={d} />
                    {capitalize(d)}
                  </li>
                ))}
              </ul>
            )}
            {card.might !== null && (
              <span
                className={styles.might}
                data-testid="card-might"
                aria-label={`Might ${card.might}`}
              >
                <MightGlyph />
                <span aria-hidden="true">{card.might}</span>
              </span>
            )}
          </div>
        )}
        {variants.length > 0 && (
          <span
            className={styles.variants}
            data-testid="card-variants"
            title={variants.join(" · ")}
          >
            +{variants.length} {variants.length === 1 ? "variant" : "variants"}
          </span>
        )}
        <span
          className={styles.support}
          data-testid="rules-support"
          data-support={ready ? "ready" : "none"}
        >
          {ready ? SUPPORT_READY : SUPPORT_MISSING}
        </span>
      </div>
    </article>
  );
}
