import { rankFor } from "@/lib/sim/online/ranks";
import styles from "./RankProgress.module.css";

export interface RankProgressProps {
  readonly rating: number;
  /** Rendered under the bar ("40 to Gold" / "Top rank"). Defaults to true. */
  readonly showLabel?: boolean;
  readonly testId?: string;
  readonly className?: string;
}

/**
 * Barra e legenda de quanto falta para o próximo rank (#1178). A faixa é
 * sempre derivada dos pontos; não existe progresso guardado.
 */
export function RankProgress({ rating, showLabel = true, testId, className }: RankProgressProps) {
  const rank = rankFor(rating);
  const percent = Math.round(Math.min(1, Math.max(0, rank.progress)) * 100);
  const nextLabel = rank.next === null ? "Top rank" : `${rank.pointsToNext} to ${rank.next.name}`;
  const label = rank.next === null ? "Top rank reached" : `Progress toward ${rank.next.name}`;
  const classes = className === undefined ? styles.progress : `${styles.progress} ${className}`;
  return (
    <div
      className={classes}
      data-testid={testId}
      data-tier={rank.tier.id}
      data-next-tier={rank.next?.id}
    >
      <div
        className={styles.track}
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={nextLabel}
      >
        <span className={styles.fill} style={{ width: `${percent}%` }} />
      </div>
      {showLabel ? <p className={styles.caption}>{nextLabel}</p> : null}
    </div>
  );
}
