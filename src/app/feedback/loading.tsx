import styles from "./feedback.module.css";

export default function FeedbackLoading() {
  return (
    <main className={styles.page} data-testid="feedback-loading-page">
      <div className={styles.loading} role="status">
        Loading feedback…
      </div>
    </main>
  );
}
