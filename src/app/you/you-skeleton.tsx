/**
 * Esqueletos de `/you` (#1311): a mesma grade e as mesmas classes da tela, para
 * o cartão carregado não mudar de altura.
 */
import { CardBack } from "./you-art";
import { YouHeader } from "./you-header";
import { MatchRowSkeleton } from "./you-matches";
import styles from "./you.module.css";

/** Barra no lugar de uma linha de texto. */
export const TextBone = ({ width }: { readonly width: number | string }) => (
  <span className={`${styles.sk} ${styles.ski}`} style={{ width }} />
);

function CardSkeleton() {
  return (
    <section className={`panel ${styles.hero}`} data-testid="you-card-skeleton">
      <CardBack />
      <div className={styles.hb}>
        <div>
          <h2>
            <TextBone width={190} />
          </h2>
          <p className={styles.note}>
            <TextBone width={150} />
          </p>
        </div>
        <div className={styles.rank}>
          <div className={styles.hr}>
            <span className={`${styles.sk} ${styles.ske}`} />
            <p className={styles.hp}>
              <TextBone width={110} />
            </p>
            <b className={`num ${styles.hpt}`}>
              <TextBone width={78} />
            </b>
          </div>
          <div>
            <span className={styles.bar} />
            <p className={`num ${styles.note} ${styles.hpb}`}>
              <span>
                <TextBone width={40} />
              </span>
              <span>
                <TextBone width={104} />
              </span>
            </p>
          </div>
        </div>
      </div>
      <div className={styles.hs}>
        <dl>
          {[0, 1, 2, 3].map((index) => (
            <div key={index}>
              <dt>
                <TextBone width={44} />
              </dt>
              <dd className="num">
                <TextBone width={66} />
              </dd>
            </div>
          ))}
        </dl>
        <div className={styles.hl}>
          <span className={styles.note}>
            <TextBone width={46} />
          </span>
          <span className={styles.l10}>
            {Array.from({ length: 10 }, (_, index) => (
              <span key={index} className={`${styles.wl} ${styles.sk}`} />
            ))}
          </span>
        </div>
      </div>
    </section>
  );
}

const PanelTitle = ({ width }: { readonly width: number }) => (
  <div className={styles.ph}>
    <h2>
      <TextBone width={width} />
    </h2>
  </div>
);

export function YouSkeleton() {
  return (
    <div role="status" aria-label="Loading your profile" data-testid="you-loading">
      <CardSkeleton />
      <div className={styles.bg}>
        <section className={`panel ${styles.cp}`}>
          <PanelTitle width={130} />
          <div className={styles.chartBox}>
            <div className={styles.chart} />
          </div>
        </section>
        <section className={`panel ${styles.lg}`}>
          <PanelTitle width={120} />
          <ul>
            {[0, 1, 2, 3].map((index) => (
              <li key={index}>
                <div className={styles.lr}>
                  <span className={`${styles.lt} ${styles.sk}`} />
                  <span className={styles.mn}>
                    <b>
                      <TextBone width="50%" />
                    </b>
                    <small>
                      <TextBone width="72%" />
                    </small>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <section className={`panel ${styles.ml}`}>
        <PanelTitle width={90} />
        <ul>
          {Array.from({ length: 6 }, (_, index) => (
            <MatchRowSkeleton key={index} />
          ))}
        </ul>
      </section>
    </div>
  );
}

/** `loading.tsx` de `/you`: antes de a tela cliente existir. */
export function YouPageSkeleton() {
  return (
    <main className={styles.page}>
      <div className={styles.stack}>
        <YouHeader summary={<TextBone width={220} />} />
        <YouSkeleton />
      </div>
    </main>
  );
}

export function MatchSkeleton() {
  return (
    <section
      className={`panel ${styles.ml}`}
      role="status"
      aria-label="Loading the match"
      data-testid="you-match-loading"
    >
      <ul>
        <MatchRowSkeleton />
      </ul>
    </section>
  );
}
