"use client";

/** Entrada de Watch a room no hub online (F7 I9c): pede o código e abre `/online/watch/<code>`. */

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ONLINE_ROOM_CODE } from "../online-session";
import { useIsOnline } from "@/components/offline/OfflineProvider";
import styles from "../online.module.css";

export function WatchEntry() {
  const router = useRouter();
  const online = useIsOnline();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!online) {
      setError("You're offline. Watching a room needs a connection.");
      return;
    }
    const normalized = code.trim().toUpperCase();
    if (!ONLINE_ROOM_CODE.test(normalized)) {
      setError("Enter a room code (4–16 uppercase letters and digits).");
      return;
    }
    setError(null);
    router.push(`/online/watch/${normalized}`);
  };

  return (
    <form className={styles.form} onSubmit={submit} aria-label="Watch a room">
      <label className={styles.field}>
        <span className={styles.label}>Room code to watch</span>
        <input
          className={`${styles.input} ${styles.codeInput}`}
          data-testid="watch-room-code-input"
          name="watch-room-code"
          value={code}
          maxLength={16}
          placeholder="ABCD2345"
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => setCode(event.target.value.toUpperCase())}
        />
      </label>
      <button
        type="submit"
        className={styles.secondary}
        data-testid="watch-room"
        disabled={!online}
        aria-disabled={!online}
      >
        Watch a room
      </button>
      {error !== null ? (
        <p className={styles.error} role="alert" data-testid="watch-entry-error">
          {error}
        </p>
      ) : null}
    </form>
  );
}
