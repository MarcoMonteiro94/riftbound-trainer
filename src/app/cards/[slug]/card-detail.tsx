"use client";

import Link from "next/link";
import { useMemo } from "react";
import { CardImage, DomainGlyph, RulesText } from "@/components/cards";
import { useLocalDecks } from "@/app/decks/local-deck";
import {
  cardRulesSupport,
  cardSlug,
  fromCatalogIndex,
  printFacts,
  type CardErrata,
  type CatalogCard,
  type CatalogIndex,
} from "@/lib/sim/cards";
import { AddToDeck } from "../add-to-deck";
import type { EditableDeck } from "../editable-decks";
import { BackLink } from "./back-link";
import styles from "./card-detail.module.css";

const TYPE_NAMES: Record<CatalogCard["type"], string> = {
  unit: "Unit",
  gear: "Gear",
  spell: "Spell",
  rune: "Rune",
  battlefield: "Battlefield",
  legend: "Legend",
};
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Art is 460px wide on a laptop (portrait) and 640px for a landscape Battlefield. */
const SIZES = "(min-width: 900px) 460px, 92vw";
const SIZES_WIDE = "(min-width: 900px) 640px, 92vw";

export interface CardDetailProps {
  readonly card: CatalogCard;
  readonly errata?: CardErrata | null;
  readonly variants: readonly { name: string; imageUrl: string | null }[];
  readonly catalog: CatalogIndex;
  readonly savedDecks: readonly EditableDeck[];
  readonly savedDecksUnavailable: boolean;
}

export function CardDetail({
  card,
  errata,
  variants,
  catalog,
  savedDecks,
  savedDecksUnavailable,
}: CardDetailProps) {
  const localDecks = useLocalDecks();
  const summaries = useMemo(() => fromCatalogIndex(catalog), [catalog]);
  const editableDecks = useMemo<EditableDeck[]>(
    () => [
      ...savedDecks,
      ...(localDecks ?? []).map((deck) => ({
        id: deck.id,
        name: deck.name,
        list: deck.list,
        local: true,
      })),
    ],
    [savedDecks, localDecks],
  );
  const landscape = card.type === "battlefield";
  const typeLine = [card.supertype && capitalize(card.supertype), TYPE_NAMES[card.type]]
    .filter(Boolean)
    .join(" ");
  const prints = card.prints.map(printFacts);
  const lead = prints[0]!;
  const ready = cardRulesSupport(card);
  const rarities = [...new Set(prints.flatMap((p) => (p.rarity ? [p.rarity] : [])))];
  const artists = [...new Set(prints.flatMap((p) => (p.artist ? [p.artist] : [])))];

  return (
    <main className={styles.page}>
      <BackLink />
      <article className={styles.layout} data-testid="card-detail">
        <div className={landscape ? styles.artWide : styles.art} data-testid="detail-art">
          <CardImage
            src={card.imageUrl}
            alt={card.name}
            sizes={landscape ? SIZES_WIDE : SIZES}
            priority
            landscape={landscape}
            frameClassName={styles.frame}
            fallback={
              <span className={styles.artFallback} aria-hidden="true">
                {TYPE_NAMES[card.type]}
              </span>
            }
          />
        </div>

        <div className={styles.info}>
          <header className={styles.head}>
            <p className={styles.overline}>{typeLine}</p>
            <h1 className={styles.title}>{card.name}</h1>
            {card.domains.length > 0 && (
              <ul className={styles.chips} aria-label="Domains">
                {card.domains.map((domain) => (
                  <li
                    key={domain}
                    className={styles.chip}
                    style={
                      { "--chip-tone": `var(--color-domain-${domain})` } as React.CSSProperties
                    }
                  >
                    <DomainGlyph domain={domain} />
                    {capitalize(domain)}
                  </li>
                ))}
              </ul>
            )}
          </header>

          {card.rulesText.length > 0 && (
            <div className={styles.rules} data-testid="detail-rules">
              <RulesText lines={card.rulesText} />
            </div>
          )}

          <dl className={styles.facts} data-testid="detail-facts">
            {card.energyCost !== null && (
              <>
                <dt>Cost</dt>
                <dd>
                  {card.energyCost} Energy
                  {card.powerCount > 0 ? `, ${card.powerCount} Power` : ""}
                </dd>
              </>
            )}
            {card.might !== null && (
              <>
                <dt>Might</dt>
                <dd>{card.might}</dd>
              </>
            )}
            <dt>Set</dt>
            <dd data-testid="detail-set">{lead.setLabel}</dd>
            <dt>Number</dt>
            <dd data-testid="detail-number">{lead.number}</dd>
            {rarities.length > 0 && (
              <>
                <dt>Rarity</dt>
                <dd data-testid="detail-rarity">{rarities.join(" · ")}</dd>
              </>
            )}
            {artists.length > 0 && (
              <>
                <dt>Artist</dt>
                <dd data-testid="detail-artist">{artists.join(" · ")}</dd>
              </>
            )}
            {errata && (
              <>
                <dt>Errata</dt>
                <dd data-testid="detail-errata">
                  Text updated on {errata.date} by{" "}
                  <a href={errata.source} target="_blank" rel="noreferrer">
                    official errata
                  </a>
                </dd>
              </>
            )}
            <dt>Trainer</dt>
            <dd>{ready ? "Trainer-ready" : "No rules script"}</dd>
          </dl>

          {prints.length > 1 && (
            <section className={styles.section} aria-labelledby="prints-heading">
              <h2 id="prints-heading" className={styles.sectionTitle}>
                Printings
              </h2>
              <ul className={styles.prints} data-testid="detail-prints">
                {prints.map((print) => (
                  <li key={print.id}>
                    <span>
                      {print.setLabel} · {print.number}
                    </span>
                    {print.finishes.length > 0 && <span>{print.finishes.join(", ")}</span>}
                    {print.rarity && <span>{print.rarity}</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {variants.length > 0 && (
            <section className={styles.section} aria-labelledby="variants-heading">
              <h2 id="variants-heading" className={styles.sectionTitle}>
                Variants
              </h2>
              <ul className={styles.variants} data-testid="detail-variants">
                {variants.map((variant) => (
                  <li key={variant.name}>
                    <Link href={`/cards/${cardSlug(variant.name)}`}>{variant.name}</Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className={styles.actions}>
            <AddToDeck
              card={card}
              catalog={summaries}
              decks={editableDecks}
              savedDecksUnavailable={savedDecksUnavailable}
            />
          </div>
        </div>
      </article>
    </main>
  );
}
