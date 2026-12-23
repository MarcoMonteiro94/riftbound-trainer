"use client";

/** Botão de copiar link de convite (online). */

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import styles from "./online.module.css";

type CopyStatus = "idle" | "copied" | "failed";

export function CopyInviteButton({
  url,
  testId = "online-copy-invite",
  variant = "panel",
}: {
  readonly url: string;
  readonly testId?: string;
  /** `table` usa o botão da mesa do Play (#1303). */
  readonly variant?: "panel" | "table";
}) {
  const table = variant === "table";
  const [status, setStatus] = useState<CopyStatus>("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  };
  const copied = status === "copied";
  return (
    <div className={styles.copyBlock} data-copied={copied ? "true" : "false"}>
      <div className={styles.copyRow}>
        <button
          type="button"
          className={table ? "btn btn-secondary" : `${styles.secondary} ${styles.copyButton}`}
          data-testid={testId}
          onClick={copy}
        >
          {copied ? (
            <Check aria-hidden="true" size={15} strokeWidth={2} />
          ) : (
            <Copy aria-hidden="true" size={15} strokeWidth={1.8} />
          )}
          {copied ? (table ? "Copied" : "Link copied") : "Copy invite link"}
        </button>
        <span className={styles.srOnly} role="status" aria-live="polite">
          {copied ? "Invite link copied." : ""}
        </span>
      </div>
      {status === "failed" ? (
        <p className={styles.copyError} role="alert">
          Couldn’t copy the link. Copy it manually:
        </p>
      ) : null}
      {url !== "" && status === "failed" ? (
        <p className={styles.inviteLink} data-testid="online-invite-url">
          {url}
        </p>
      ) : null}
    </div>
  );
}
