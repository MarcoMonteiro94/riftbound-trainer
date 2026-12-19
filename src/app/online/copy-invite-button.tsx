"use client";

/** Botão de copiar link de convite (online). */

import { useState } from "react";
import styles from "./online.module.css";

export function CopyInviteButton({
  url,
  testId = "online-copy-invite",
}: {
  readonly url: string;
  readonly testId?: string;
}) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setFailed(false);
    } catch {
      setCopied(false);
      setFailed(true);
    }
  };
  return (
    <div className={styles.copyRow}>
      <button type="button" className={styles.secondary} data-testid={testId} onClick={copy}>
        {copied ? "Link copied" : "Copy invite link"}
      </button>
      {failed ? (
        <span className={styles.copyFallback} data-testid="online-invite-url">
          {url}
        </span>
      ) : null}
    </div>
  );
}
