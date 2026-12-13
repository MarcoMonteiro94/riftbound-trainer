import type { CSSProperties, ReactNode } from "react";
import type { CatalogCard } from "@/lib/sim/cards";
import { RulesText } from "./RulesText";
import styles from "./cards.module.css";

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
}

/** One catalog card: name, type, domains, cost, Might, keywords and rules text. */
export function CardTile({ card, actions }: CardTileProps) {
  const tone = card.domains[0] ? `var(--color-domain-${card.domains[0]})` : "var(--color-border)";
  const typeLine = [card.supertype && capitalize(card.supertype), TYPE_NAMES[card.type]]
    .filter(Boolean)
    .join(" ");
  return (
    <article
      className={styles.tile}
      style={{ "--tile-tone": tone } as CSSProperties}
      data-testid="card-tile"
      data-card-name={card.name}
      data-card-type={card.type}
      data-card-domains={card.domains.join(" ")}
    >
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
                {"◆".repeat(card.powerCount)}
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
            <span aria-hidden="true">⚔ {card.might}</span>
          </span>
        )}
      </p>
      {card.domains.length > 0 && (
        <ul className={styles.chips} aria-label="Domains">
          {card.domains.map((d) => (
            <li
              key={d}
              className={styles.domain}
              style={{ "--chip-tone": `var(--color-domain-${d})` } as CSSProperties}
            >
              {capitalize(d)}
            </li>
          ))}
        </ul>
      )}
      {card.printedKeywords.length > 0 && (
        <ul className={styles.chips} aria-label="Keywords">
          {card.printedKeywords.map((k) => (
            <li key={`${k.name}${k.value ?? ""}`} className={styles.keyword}>
              {k.value === undefined ? k.name : `${k.name} ${k.value}`}
            </li>
          ))}
        </ul>
      )}
      {card.rulesText.length > 0 && <RulesText lines={card.rulesText} />}
      {actions && <footer className={styles.actions}>{actions}</footer>}
    </article>
  );
}
