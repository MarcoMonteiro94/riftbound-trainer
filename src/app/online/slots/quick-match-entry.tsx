"use client";

/** Entrada de Quick match no hub online (F7 I8b, extraída do OnlineHub). */

import styles from "../online.module.css";

export function QuickMatchEntry() {
  return (
    <button type="button" className={styles.comingButton} disabled>
      Quick match · Coming soon
    </button>
  );
}
