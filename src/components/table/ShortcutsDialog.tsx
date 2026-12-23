"use client";

import { Fragment, useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { SHORTCUTS } from "./shortcuts";
import { ShortcutListKey } from "./ShortcutKey";
import styles from "./shortcuts.module.css";

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface ShortcutsDialogProps {
  readonly onClose: () => void;
  /** Hold exists only where Auto resolve does (#1296): not online or on the same device. */
  readonly hold?: boolean;
}

/**
 * The "?" list (#1286): every shortcut read from the one registry table.
 * Modal over the match; Escape, "?" (handled by the match listener) or the
 * Close button closes it; Tab stays inside and focus returns where it was.
 */
export function ShortcutsDialog({ onClose, hold = true }: ShortcutsDialogProps) {
  const baseId = useId();
  const titleId = `${baseId}-title`;
  const panelRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous =
      document.activeElement instanceof HTMLElement && document.activeElement !== document.body
        ? document.activeElement
        : null;
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const panel = panelRef.current;
      if (panel === null) return;
      const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !panel.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !panel.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (previous !== null && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [onClose]);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      className={styles.backdrop}
      data-testid="shortcuts-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={panelRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="shortcuts-dialog"
      >
        <div className={styles.head}>
          <h2 id={titleId} className={styles.title}>
            Keyboard shortcuts
          </h2>
          <button ref={closeRef} type="button" className={styles.close} onClick={onClose}>
            Close
          </button>
        </div>
        <p className={styles.lead}>
          Desktop keys. The key hint shows inside the button when a mouse or keyboard is connected.
        </p>
        <ul className={styles.list} aria-label="Match shortcuts">
          {SHORTCUTS.filter((entry) => hold || entry.id !== "hold").map((entry) => {
            const alternatives = entry.keys.split(" or ");
            return (
              <li key={entry.id} className={styles.row} data-shortcut-row={entry.id}>
                <span className={styles.keys}>
                  {alternatives.map((alternative, index) => (
                    <Fragment key={alternative}>
                      {index > 0 ? <span className={styles.or}> or </span> : null}
                      <ShortcutListKey>{alternative}</ShortcutListKey>
                    </Fragment>
                  ))}
                </span>
                <p className={styles.label}>{entry.label}</p>
              </li>
            );
          })}
        </ul>
      </section>
    </div>,
    document.body,
  );
}
