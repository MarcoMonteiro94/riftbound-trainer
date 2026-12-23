/** A mesa antes de os decks e as escolhas guardadas chegarem (#1301): o título é o de verdade. */

import { BookOpen, History, Trophy } from "lucide-react";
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

export function PlaySkeleton({ leaderboard = true }: { readonly leaderboard?: boolean }) {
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
      <div className={styles.screen}>
        <div className={styles.head}>
          <h1>Play</h1>
          <span
            className={`${styles.bar} ${styles.tabs} ${styles.tabsBar}`}
            aria-hidden="true"
            data-testid="play-skeleton-tabs"
          />
        </div>
        <div
          className={`panel ${styles.table}`}
          aria-hidden="true"
          data-testid="play-skeleton-table"
        >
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
            <div className={styles.above}>
              <Bar width="80px" height={48} className={styles.deskOnly} />
            </div>
            <span className={`btn btn-secondary ${styles.go}`} data-testid="play-skeleton-go">
              <Bar width="55%" height={14} />
            </span>
            <div className={styles.below}>
              <Bar width="150px" height={18} className={styles.deskOnly} />
            </div>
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
        {/* Invisíveis, mas com a largura dos links: deitado, as abas dividem a linha com eles. */}
        <div className={`${styles.links} ${styles.ghost}`} aria-hidden="true">
          {[
            { label: "Tutorial", Icon: BookOpen, Tag: "span" as const },
            // Botão como o de verdade: o texto dele mede uns 2px a mais que num span.
            { label: "History", Icon: History, Tag: "button" as const },
            ...(leaderboard ? [{ label: "Leaderboard", Icon: Trophy, Tag: "span" as const }] : []),
          ].map(({ label, Icon, Tag }) => (
            <Tag key={label} className={styles.lnk2}>
              <Icon size={16} />
              {label}
            </Tag>
          ))}
        </div>
      </div>
    </main>
  );
}
