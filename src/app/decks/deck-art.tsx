import { CardImage, DomainGlyph } from "@/components/cards";
import type { Domain } from "@/lib/sim/engine";
import styles from "./deck-art.module.css";

const domainName = (domain: Domain) => domain[0]!.toUpperCase() + domain.slice(1);

/** "Fire / Order", or "Colorless" for a deck with no domain. */
export const domainList = (domains: readonly Domain[]) =>
  domains.length === 0 ? "Colorless" : domains.map(domainName).join(" / ");

/** Legend and Chosen Champion art, stacked as the deck cover. */
export function DeckCover({
  artUrls,
  size,
}: {
  readonly artUrls: readonly (string | null)[];
  readonly size: "large" | "small";
}) {
  const [legend, champion] = artUrls;
  return (
    <span
      className={`${styles.cover} ${size === "large" ? styles.coverLarge : styles.coverSmall}`}
      data-deck-cover
    >
      <CardImage
        src={champion}
        sizes="80px"
        frameClassName={styles.coverBack}
        fallback={<span className={styles.coverFallback} />}
      />
      <CardImage
        src={legend}
        sizes="80px"
        frameClassName={styles.coverFront}
        fallback={<span className={styles.coverFallback} />}
      />
    </span>
  );
}

export function DomainGlyphs({ domains }: { readonly domains: readonly Domain[] }) {
  if (domains.length === 0) return null;
  return (
    <span className={styles.domains} aria-label={domainList(domains)}>
      {domains.map((domain) => (
        <DomainGlyph key={domain} domain={domain} className={styles.domainGlyph} />
      ))}
    </span>
  );
}
