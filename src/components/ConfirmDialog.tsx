"use client";

import { useEffect, useId, useRef, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import styles from "./confirm-dialog.module.css";

export interface ConfirmDialogProps {
  readonly title: string;
  readonly children: ReactNode;
  readonly cancelLabel?: string;
  readonly confirmLabel: string;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
  readonly confirmTestId?: string;
  readonly cancelTestId?: string;
}

/** Diálogo de confirmação (reset): modal, fundo inert, Cancel com autofoco, Esc fecha, foco volta ao gatilho. */
export function ConfirmDialog({
  title,
  children,
  cancelLabel = "Cancel",
  confirmLabel,
  onCancel,
  onConfirm,
  confirmTestId,
  cancelTestId,
}: ConfirmDialogProps) {
  const titleId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  useEffect(() => {
    if (!mounted) return;
    const trigger = document.activeElement;
    cancelRef.current?.focus();
    const body = document.body;
    const inerted: HTMLElement[] = [];
    for (const child of Array.from(body.children)) {
      if (!(child instanceof HTMLElement)) continue;
      if (dialogRef.current?.contains(child)) continue;
      if (!child.inert && !child.hasAttribute("data-confirm-portal")) {
        child.inert = true;
        inerted.push(child);
      }
    }
    return () => {
      for (const child of inerted) child.inert = false;
      // Depois de tirar o inert: elemento inert não recebe foco.
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, [mounted]);
  if (!mounted) return null;
  return createPortal(
    <div
      className={styles.backdrop}
      data-confirm-portal
      onMouseDown={(event) => {
        if (event.target !== event.currentTarget) return;
        // Sem isto o navegador move o foco para o body depois que o diálogo sai.
        event.preventDefault();
        onCancel();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={styles.dialog}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            onCancel();
            return;
          }
          if (event.key !== "Tab") return;
          const focusable = [
            ...(dialogRef.current?.querySelectorAll<HTMLElement>(
              'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
            ) ?? []),
          ];
          if (focusable.length === 0) return;
          const first = focusable[0]!;
          const last = focusable[focusable.length - 1]!;
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }}
      >
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>
        <div className={styles.body}>{children}</div>
        <div className={styles.actions}>
          <button
            ref={cancelRef}
            type="button"
            className={styles.cancel}
            data-testid={cancelTestId}
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={styles.confirm}
            data-testid={confirmTestId}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
