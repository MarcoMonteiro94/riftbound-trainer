"use client";

/** Entrada de Watch a room no hub online (F7 I9c, extraída do OnlineHub). */

import styles from "../online.module.css";

export function WatchEntry() {
  return (
    <button type="button" className={styles.comingButton} disabled>
      Watch a room · Coming soon
    </button>
  );
}
