/** A mesa antes de os decks e as escolhas guardadas chegarem (#1301). Mesmo desenho, sem texto. */

import { cardbackAssetUrl, DEFAULT_SEAT_COSMETICS } from "@/lib/cosmetics";
import styles from "./play-screen.module.css";

function Bar({
  width,
  height,
  className = "",
}: {
  readonly width: string;
  readonly height: number;
  readonly className?: string;
}) {
  return <span className={`${styles.bar} ${className}`} style={{ width, height }} />;
}

export function PlaySkeleton() {
  const back = (
    <div className={`${styles.art} ${styles.cardBack}`}>
      <span
        style={{ backgroundImage: `url(${cardbackAssetUrl(DEFAULT_SEAT_COSMETICS.cardback)})` }}
      />
    </div>
  );
  return (
    <main className={styles.page} data-testid="play-loading" aria-busy="true">
      <p role="status" className={styles.sr}>
        Loading your decks
      </p>
      <div className={styles.screen} aria-hidden="true">
        <div className={styles.head}>
          <Bar width="520px" height={44} />
        </div>
        <div className={`panel ${styles.table}`}>
          <div className={`${styles.side} ${styles.me}`}>
            <div className={styles.text}>
              <Bar width="60px" height={14} />
              <Bar width="160px" height={26} />
              <Bar width="110px" height={14} />
              <Bar width="150px" height={44} />
            </div>
            <div className={`${styles.art} ${styles.blank}`} />
          </div>
          <div className={styles.mid}>
            <Bar width="80px" height={44} className={styles.deskOnly} />
            <Bar width="240px" height={56} className={styles.goBar} />
            <Bar width="150px" height={14} className={styles.deskOnly} />
          </div>
          <div className={`${styles.side} ${styles.op}`}>
            {back}
            <div className={styles.text}>
              <Bar width="150px" height={26} />
              <Bar width="100%" height={62} />
              <Bar width="100%" height={62} className={styles.deskOnly} />
            </div>
          </div>
        </div>
        <div className={styles.links} />
      </div>
    </main>
  );
}
