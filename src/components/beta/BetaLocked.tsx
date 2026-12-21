/**
 * Tela amigável de feature ainda em teste (#1209): Stats, Leaderboard e You
 * continuam restritos às contas beta; usuários novos veem esta mensagem em vez
 * de 404 seco, com caminhos de volta para Play e Home.
 */
import Link from "next/link";
import styles from "./BetaLocked.module.css";

export type BetaFeature = "stats" | "leaderboard" | "you";

const COPY: Readonly<Record<BetaFeature, { readonly title: string; readonly body: string }>> = {
  stats: {
    title: "Global stats are coming soon",
    body: "We're still testing stats for everyone. Play Practice or Casual while we finish it.",
  },
  leaderboard: {
    title: "Leaderboard is coming soon",
    body: "Ranked standings are still in testing. Play Practice or Casual while we finish it.",
  },
  you: {
    title: "Your stats are coming soon",
    body: "Match history and personal stats are still in testing. Play Practice or Casual while we finish it.",
  },
};

export function BetaLocked({ feature }: { readonly feature: BetaFeature }) {
  const copy = COPY[feature];
  return (
    <section className={styles.wrap} aria-labelledby={`beta-locked-${feature}`}>
      <div className={styles.card} data-testid="beta-locked" data-feature={feature}>
        <span className={styles.icon} aria-hidden="true">
          <svg viewBox="0 0 24 24" focusable="false">
            <rect
              x="5"
              y="10"
              width="14"
              height="10"
              rx="2"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
            />
            <path
              d="M8.5 10V7.5a3.5 3.5 0 0 1 7 0V10"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
            />
            <circle cx="12" cy="15" r="1.4" fill="currentColor" />
          </svg>
        </span>
        <p className={styles.eyebrow}>Coming soon</p>
        <h1 id={`beta-locked-${feature}`} className={styles.title} data-testid="beta-locked-title">
          {copy.title}
        </h1>
        <p className={styles.body}>{copy.body}</p>
        <div className={styles.actions}>
          <Link href="/play" className="btn btn-primary" data-testid="beta-locked-play">
            Play now
          </Link>
          <Link href="/" className="btn btn-secondary" data-testid="beta-locked-home">
            Back to home
          </Link>
        </div>
      </div>
    </section>
  );
}
