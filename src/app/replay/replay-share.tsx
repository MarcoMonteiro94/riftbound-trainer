"use client";

/**
 * "Copy link" do replay online (#1471). No celular abre o compartilhamento do
 * aparelho quando existe; senão copia, e se não der mostra o link num campo.
 */

import { useEffect, useRef, useState } from "react";
import { Check, Link2, X } from "lucide-react";
import { copyToClipboard } from "@/lib/clipboard";
import styles from "./replay.module.css";

const COPIED_MS = 2_000;

export function ReplayShare({ path }: { readonly path: string }) {
  const [copied, setCopied] = useState(false);
  /** O link à mostra, quando a cópia falhou. */
  const [link, setLink] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [link]);

  async function share() {
    const url = `${window.location.origin}${path}`;
    const phone = window.matchMedia?.("(pointer: coarse)").matches === true;
    if (phone && typeof navigator.share === "function") {
      try {
        await navigator.share({ url });
        return;
      } catch (error) {
        // Fechar a folha de compartilhamento não é erro.
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    const ok = await copyToClipboard(url);
    setCopied(ok);
    setLink(ok ? null : url);
  }

  return (
    <div className={styles.share}>
      <button
        type="button"
        className={styles.shareButton}
        data-testid="replay-copy-link"
        data-state={copied ? "copied" : "idle"}
        onClick={() => void share()}
      >
        {copied ? <Check size={18} aria-hidden="true" /> : <Link2 size={18} aria-hidden="true" />}
        {/* Os dois rótulos ocupam o mesmo lugar: a largura não muda. */}
        <span className={styles.shareLabel}>
          <span aria-hidden={copied || undefined}>Copy link</span>
          <span aria-hidden={!copied || undefined}>Copied</span>
        </span>
      </button>
      <span className={styles.srOnly} role="status">
        {copied ? "Link copied." : link ? "Select and copy the link." : ""}
      </span>
      {link ? (
        <div className={styles.shareFallback}>
          <p>Select and copy the link.</p>
          <input
            ref={input}
            type="text"
            readOnly
            value={link}
            aria-label="Replay link"
            onFocus={(event) => event.currentTarget.select()}
            onKeyDown={(event) => {
              if (event.key === "Escape") setLink(null);
            }}
          />
          <button
            type="button"
            className={styles.icon}
            aria-label="Close"
            onClick={() => setLink(null)}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
