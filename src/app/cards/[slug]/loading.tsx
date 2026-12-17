import styles from "./card-detail.module.css";

export default function Loading() {
  return (
    <main className={styles.page} role="status" aria-busy="true" aria-label="Loading card">
      <div className={styles.skeletonArt} />
    </main>
  );
}
