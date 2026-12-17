import type { CSSProperties, ReactNode } from "react";
import { cardRulesSupport, setName, type CatalogCard } from "@/lib/sim/cards";
import { CardImage } from "./CardImage";
import { DomainGlyph, MightGlyph, RainbowGlyph } from "./glyphs";
import { RulesText } from "./RulesText";
import { useCardPreview } from "./CardPreview";
import styles from "./cards.module.css";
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

export interface CardTileProps {
  readonly card: CatalogCard;
  /** Extra controls for the tile footer (the deck editor puts its add button here). */
  readonly actions?: ReactNode;
  /** Show the full names of the sets the card was printed in. */
  readonly showSets?: boolean;
  /** `grid` puts the art first for the deck builder catalog; `row` is the library tile. */
  readonly variant?: "row" | "grid";
  /** Copies in the deck, shown as a badge on the grid tile. */
  readonly count?: number;
  /** Pointer shortcut: clicking the art adds one copy in the deck builder. */
  readonly onArtClick?: () => void;
  /** Above-the-fold LCP art: eager/high priority with a preload; the rest lazy. */
  readonly priority?: boolean;
}

/** One catalog card: name, type, domains, cost, Might, keywords and rules text. */
export function CardTile({
  card,
  actions,
  showSets = false,
  variant = "row",
  count = 0,
  onArtClick,
  priority = false,
}: CardTileProps) {
  const tone = card.domains[0] ? `var(--color-domain-${card.domains[0]})` : "var(--color-border)";
  const typeLine = [card.supertype && capitalize(card.supertype), TYPE_NAMES[card.type]]
    .filter(Boolean)
    .join(" ");
  const { bind, portal } = useCardPreview({
    name: card.name,
    typeLine,
    imageUrl: card.imageUrl,
    rulesText: card.rulesText,
    landscape: card.type === "battlefield",
  });
  const grid = variant === "grid";
  const ready = cardRulesSupport(card);
  return (
    <article
      className={grid ? `${styles.tile} ${styles.tileGrid}` : styles.tile}
      style={{ "--tile-tone": tone } as CSSProperties}
      data-testid="card-tile"
      data-card-name={card.name}
      data-card-type={card.type}
      data-card-domains={card.domains.join(" ")}
      data-rules-support={ready ? "ready" : "none"}
    >
      <div className={grid ? styles.tileArtWrap : undefined}>
        <CardImage
          src={card.imageUrl}
          priority={priority}
          landscape={card.type === "battlefield"}
          sizes={
            grid
              ? card.type === "battlefield"
                ? "(max-width: 719px) 42vw, 220px"
                : "(max-width: 719px) 42vw, 220px"
              : card.type === "battlefield"
                ? "128px"
                : "96px"
          }
          frameClassName={
            grid
              ? card.type === "battlefield"
                ? styles.tileArtGridWide
                : styles.tileArtGrid
              : card.type === "battlefield"
                ? styles.tileArtWide
                : styles.tileArt
          }
          frameProps={grid && onArtClick ? { ...bind, onClick: onArtClick } : bind}
        />
        {grid && count > 0 && (
          <span className={styles.tileCount} aria-hidden="true">
            ×{count}
          </span>
        )}
      </div>
      {portal}
      <div className={styles.tileBody}>
        <header className={styles.tileHead}>
          <h3 className={styles.tileName}>{card.name}</h3>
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
        </header>
        <p className={styles.meta}>
          <span data-testid="card-type">{typeLine}</span>
          {card.might !== null && (
            <span
              className={styles.might}
              data-testid="card-might"
              aria-label={`Might ${card.might}`}
            >
              <span className={styles.mightValue} aria-hidden="true">
                <MightGlyph />
                {card.might}
              </span>
            </span>
          )}
        </p>
        <span
          className={styles.support}
          data-testid="rules-support"
          data-support={ready ? "ready" : "none"}
        >
          {ready ? SUPPORT_READY : SUPPORT_MISSING}
        </span>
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
        {!grid && card.printedKeywords.length > 0 && (
          <ul className={styles.chips} aria-label="Keywords">
            {card.printedKeywords.map((k) => (
              <li key={`${k.name}${k.value ?? ""}`} className={styles.keyword}>
                {k.value === undefined ? k.name : `${k.name} ${k.value}`}
              </li>
            ))}
          </ul>
        )}
        {!grid && card.rulesText.length > 0 && <RulesText lines={card.rulesText} />}
        {showSets && (
          <p className={styles.sets} data-testid="card-sets">
            {[...new Set(card.prints.map((p) => setName(p.set)))].join(" · ")}
          </p>
        )}
        {actions && <footer className={styles.actions}>{actions}</footer>}
      </div>
    </article>
  );
}
