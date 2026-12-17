"use client";

import { CardImage, RulesText, useCardPreview } from "@/components/cards";
import type { CardView } from "@/lib/sim/client";
import styles from "./help.module.css";

const TYPE_NAMES: Readonly<Record<string, string>> = {
  unit: "Unit",
  gear: "Gear",
  spell: "Spell",
  rune: "Rune",
  battlefield: "Battlefield",
  legend: "Legend",
};

export interface CardDetailProps {
  readonly card: CardView;
  readonly reason: string;
  readonly nextStep: string;
  readonly onClose: () => void;
}

/** Why an unplayable card cannot be played now, with its preview (#268). */
export function CardDetail({ card, reason, nextStep, onClose }: CardDetailProps) {
  const type = card.type === null ? null : (TYPE_NAMES[card.type] ?? card.type);
  const { bind, portal } = useCardPreview(
    {
      name: card.name,
      typeLine: type,
      imageUrl: card.imageUrl,
      rulesText: card.rulesText,
      landscape: card.type === "battlefield",
    },
    { clickToOpen: true, hover: false, notice: `Can't play: ${reason}` },
  );
  return (
    <aside
      className={styles.detail}
      data-testid="card-detail"
      role="dialog"
      aria-labelledby="card-detail-title"
    >
      <div className={styles.detailHead}>
        <div>
          <p className={styles.eyebrow}>Can&apos;t play now</p>
          <h2 id="card-detail-title" className={styles.detailTitle}>
            {card.name}
          </h2>
        </div>
        <div className={styles.detailActions}>
          <button type="button" className={styles.closeButton} aria-haspopup="dialog" {...bind}>
            View card
          </button>
          <button
            type="button"
            className={styles.closeButton}
            aria-label="Close card details"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </div>
      {portal}
      <div className={styles.detailBody}>
        <div className={styles.detailPreview} data-testid="card-detail-preview">
          <CardImage
            src={card.imageUrl}
            sizes="128px"
            frameClassName={styles.detailArt}
            fallback={<span className={styles.artFallback}>{card.name}</span>}
          />
        </div>
        <div className={styles.detailCopy}>
          {type !== null ? <p className={styles.detailType}>{type}</p> : null}
          <p className={styles.reason} data-testid="unplayable-reason">
            {reason}
          </p>
          <p className={styles.nextStep} data-testid="unplayable-next-step">
            {nextStep}
          </p>
          {card.rulesText.length > 0 ? <RulesText lines={card.rulesText} /> : null}
        </div>
      </div>
    </aside>
  );
}
