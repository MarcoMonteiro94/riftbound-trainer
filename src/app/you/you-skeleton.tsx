/**
 * Skeletons de `/you` e `/you/matches/[id]` (S7, #1101): mesma estrutura e
 * altura dos blocos carregados para não haver CLS; `aria-busy` + status para
 * leitores de ecrã.
 */
import styles from "./you.module.css";

const SUMMARY_CARDS = [0, 1, 2, 3];
const TOP_DECK_ROWS = [0, 1, 2];
const MATCH_ROWS = [0, 1, 2, 3];

function SummaryBlocks() {
  return (
    <>
      <div className={styles.skeletonSummary} aria-hidden="true">
        {SUMMARY_CARDS.map((key) => (
          <div key={key} className={styles.skeletonCard} />
        ))}
      </div>
      <div className={styles.skeletonPanel} aria-hidden="true" />
      <div className={styles.skeletonList} aria-hidden="true">
        {MATCH_ROWS.map((key) => (
          <div key={key} className={styles.skeletonMatch} />
        ))}
      </div>
    </>
  );
}

export function YouBodySkeleton() {
  return (
    <div className={styles.skeletonBody} aria-busy="true" data-testid="you-loading">
      <p className={styles.srOnly} role="status">
        Loading your stats…
      </p>
      <SummaryBlocks />
    </div>
  );
}

export function YouTopDecksSkeleton() {
  return (
    <div className={styles.skeletonList} aria-hidden="true">
      {TOP_DECK_ROWS.map((key) => (
        <div key={key} className={styles.skeletonRow} />
      ))}
    </div>
  );
}

export function YouPageSkeleton() {
  return (
    <main
      className={styles.page}
      aria-busy="true"
      data-testid="you-page-loading"
      id="you-loading-main"
    >
      <p className={styles.srOnly} role="status">
        Loading your stats…
      </p>
      <div className={styles.pageInner}>
        <header className={styles.head}>
          <div className={styles.headCopy}>
            <div className={styles.skeletonKicker} />
            <div className={styles.skeletonTitle} />
            <div className={styles.skeletonSubtitle} />
          </div>
          <div className={styles.skeletonProfile} />
        </header>
        <SummaryBlocks />
      </div>
    </main>
  );
}

export function MatchDetailBodySkeleton() {
  return (
    <div className={styles.skeletonBody} aria-busy="true" data-testid="you-match-loading">
      <p className={styles.srOnly} role="status">
        Loading match…
      </p>
      <div className={styles.skeletonPanel} aria-hidden="true" />
      <div className={styles.skeletonTwoCols} aria-hidden="true">
        <div className={styles.skeletonPanel} />
        <div className={styles.skeletonPanel} />
      </div>
      <div className={styles.skeletonList} aria-hidden="true">
        {[0, 1].map((key) => (
          <div key={key} className={styles.skeletonRow} />
        ))}
      </div>
    </div>
  );
}

export function MatchDetailPageSkeleton() {
  return (
    <main
      className={styles.page}
      aria-busy="true"
      data-testid="you-match-page-loading"
      id="you-match-loading-main"
    >
      <p className={styles.srOnly} role="status">
        Loading match…
      </p>
      <div className={styles.pageInner}>
        <header className={styles.head}>
          <div className={styles.headCopy}>
            <div className={styles.skeletonKicker} />
            <div className={styles.skeletonTitle} />
            <div className={styles.skeletonSubtitle} />
          </div>
        </header>
        <div className={styles.skeletonPanel} aria-hidden="true" />
        <div className={styles.skeletonTwoCols} aria-hidden="true">
          <div className={styles.skeletonPanel} />
          <div className={styles.skeletonPanel} />
        </div>
        <div className={styles.skeletonList} aria-hidden="true">
          {[0, 1].map((key) => (
            <div key={key} className={styles.skeletonRow} />
          ))}
        </div>
      </div>
    </main>
  );
}
