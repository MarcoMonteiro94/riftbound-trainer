import { LibrarySkeleton } from "./library-skeleton";
import styles from "./cards.module.css";

export default function Loading() {
  return (
    <main className={styles.page}>
      <LibrarySkeleton />
    </main>
  );
}
