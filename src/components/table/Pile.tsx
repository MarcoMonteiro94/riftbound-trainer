import type { ReactNode } from "react";
import type { CardView } from "@/lib/sim/client";
import { CardImage } from "@/components/cards";
import styles from "./pile.module.css";

export type PileKind = "rune-deck" | "main-deck" | "trash" | "banishment";

const cards = (count: number) => `${count} ${count === 1 ? "card" : "cards"}`;

/** "Opponent: Trash, 3 cards": the pile's accessible name. */
export function pileLabel(owner: string, zone: string, count: number) {
  return `${owner}: ${zone}, ${cards(count)}`;
}

/** The top card face up, or its text tile when it has no art. */
export function PileTop({ card }: { readonly card: CardView }) {
  const tile = <span className={styles.tile}>{card.hidden ? "" : card.name}</span>;
  if (card.hidden || card.facedown) return <span className={styles.back} />;
  return (
    <CardImage src={card.imageUrl} sizes="128px" frameClassName={styles.art} fallback={tile} />
  );
}

/**
 * What a pile looks like: a stack of cards with a dark count chip and, on
 * hover or focus, its zone name and count. `face` is the top card shown face up;
 * without one the pile shows card backs, and an empty pile a dashed slot with its chip.
 */
function PileBody({
  zone,
  count,
  face,
}: {
  readonly zone: string;
  readonly count: number;
  readonly face?: ReactNode;
}) {
  return (
    <>
      <span className={styles.stack} aria-hidden="true">
        {count > 0 ? (face ?? <span className={styles.back} />) : null}
      </span>
      <b className={styles.chip} aria-hidden="true" data-testid="pile-count">
        {count}
      </b>
      <span className={styles.tip} role="tooltip">
        {zone} · {cards(count)}
      </span>
    </>
  );
}

interface PileProps {
  readonly kind: PileKind;
  readonly owner: string;
  readonly zone: string;
  readonly count: number;
  readonly face?: ReactNode;
  /** The opponent's pile: its art faces them, its tooltip opens downward. */
  readonly flipped?: boolean;
}

/** A pile you can read but not open: Rune Deck, Main Deck, Banishment. */
export function Pile({ kind, owner, zone, count, face, flipped = false }: PileProps) {
  return (
    <div
      role="img"
      tabIndex={0}
      aria-label={pileLabel(owner, zone, count)}
      className={styles.pile}
      data-pile={kind}
      data-empty={count === 0 || undefined}
      data-flipped={flipped || undefined}
    >
      <PileBody zone={zone} count={count} face={face} />
    </div>
  );
}

/** A pile that opens its list: the Trash, or a Main Deck revealed in hot-seat. */
export function RevealPile({
  kind,
  owner,
  zone,
  count,
  face,
  flipped = false,
  hint,
  area,
  children,
}: PileProps & {
  /** Appended to the accessible name: what opening it shows. */
  readonly hint: string;
  readonly area?: string;
  readonly children: ReactNode;
}) {
  return (
    <details className={styles.reveal} data-area={area} data-flipped={flipped || undefined}>
      <summary
        aria-label={`${pileLabel(owner, zone, count)}. ${hint}`}
        className={styles.pile}
        data-pile={kind}
        data-empty={count === 0 || undefined}
        data-flipped={flipped || undefined}
      >
        <PileBody zone={zone} count={count} face={face} />
      </summary>
      <div className={styles.list}>
        <p className={styles.listTitle}>
          {zone} · {cards(count)}
        </p>
        {children}
      </div>
    </details>
  );
}
