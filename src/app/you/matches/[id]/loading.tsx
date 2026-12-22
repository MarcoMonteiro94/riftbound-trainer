import { MatchSkeleton } from "../../you-skeleton";
import styles from "../../you.module.css";

/** `/you/matches/[id]` loading: skeleton com a altura da linha da partida. */
export default function YouMatchLoading() {
  return (
    <main className={styles.page}>
      <div className={styles.stack}>
        <MatchSkeleton />
      </div>
    </main>
  );
}
