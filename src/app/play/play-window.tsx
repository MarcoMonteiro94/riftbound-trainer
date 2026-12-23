"use client";

/**
 * Janela da mesa do Play (#1301): modal com foco preso, Esc e toque fora fecham
 * e o foco volta para o botão que abriu.
 */

import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { lockDocumentScroll } from "@/components/document-scroll-lock";
import styles from "./play-window.module.css";

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface PlayWindowProps {
  readonly title: string;
  readonly onClose: () => void;
  /** Recebe o foco de volta ao fechar. */
  readonly returnFocus: HTMLElement | null;
  /** `sheet` sobe de baixo no celular; `top` fica no alto (teclado aberto). */
  readonly placement?: "center" | "sheet" | "top";
  readonly children: ReactNode;
  readonly testId?: string;
}

export function PlayWindow({
  title,
  onClose,
  returnFocus,
  placement = "center",
  children,
  testId,
}: PlayWindowProps) {
  const titleId = useId();
  const layerRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  // Um arrasto que começa dentro e solta fora não fecha.
  const pressedOutside = useRef(true);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const layer = layerRef.current!;
    const dialog = dialogRef.current!;
    const unlock = lockDocumentScroll(layer);
    const inerted: HTMLElement[] = [];
    for (const child of Array.from(document.body.children)) {
      if (!(child instanceof HTMLElement) || child === layer || child.inert) continue;
      child.inert = true;
      inerted.push(child);
    }
    (dialog.querySelector<HTMLElement>("[data-autofocus]") ?? dialog).focus();
    const onKeyDown = (event: KeyboardEvent) => {
      // Um diálogo por cima desta janela já tratou a tecla.
      if (event.defaultPrevented) return;
      if (event.key === "Escape") {
        event.preventDefault();
        close.current();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (element) => element.getClientRects().length > 0,
      );
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) return;
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      for (const child of inerted) child.inert = false;
      unlock();
      // Só depois de tirar o inert: elemento inerte não recebe foco.
      if (returnFocus?.isConnected) returnFocus.focus();
    };
  }, [returnFocus]);

  return createPortal(
    <div
      ref={layerRef}
      className={`${styles.layer} ${styles[placement]}`}
      onMouseDown={(event) => {
        pressedOutside.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && pressedOutside.current) onClose();
      }}
    >
      <section
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid={testId}
      >
        <header className={styles.head}>
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="btn-icon" aria-label="Close" onClick={onClose}>
            <X aria-hidden="true" size={18} />
          </button>
        </header>
        <div className={styles.body}>{children}</div>
      </section>
    </div>,
    document.body,
  );
}
