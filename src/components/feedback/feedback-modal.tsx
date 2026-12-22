"use client";

import { X } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { lockDocumentScroll } from "@/components/document-scroll-lock";
import styles from "./feedback-modal.module.css";

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface FeedbackModalProps {
  readonly title: string;
  readonly description?: string;
  readonly onClose: () => void;
  /** While busy, Escape/backdrop/close are ignored so a request is not lost. */
  readonly busy?: boolean;
  readonly children: ReactNode;
  readonly testId?: string;
  readonly initialFocusRef?: RefObject<HTMLElement | null>;
  /** Where focus goes if the opener was hidden or disconnected while the modal was open. */
  readonly returnFocusFallbackRef?: RefObject<HTMLElement | null>;
}

function isUsableFocusTarget(element: HTMLElement | null): element is HTMLElement {
  if (element === null || !element.isConnected) return false;
  if (element === document.body || element === document.documentElement) return false;
  if (element.closest("[inert]") !== null) return false;
  if (element.hasAttribute("disabled") || element.getAttribute("aria-disabled") === "true") {
    return false;
  }
  for (let node: HTMLElement | null = element; node !== null; node = node.parentElement) {
    if (node.hidden) return false;
    const style = window.getComputedStyle(node);
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.visibility === "collapse"
    ) {
      return false;
    }
  }
  if (document.documentElement.clientWidth > 0 && element.getClientRects().length === 0) {
    return false;
  }
  return true;
}

/**
 * Modal da área de feedback (novo feedback, bug report e criar issue):
 * portal para `document.body`, scrim, foco preso, `aria-modal`, Esc/backdrop
 * fecham e o resto da página fica `inert`/`aria-hidden` enquanto aberto.
 */
export function FeedbackModal({
  title,
  description,
  onClose,
  busy = false,
  children,
  testId,
  initialFocusRef,
  returnFocusFallbackRef,
}: FeedbackModalProps) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const fallbackFocusRef = useRef(returnFocusFallbackRef);
  useEffect(() => {
    fallbackFocusRef.current = returnFocusFallbackRef;
  });
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  useEffect(() => {
    if (!mounted) return;
    const previous =
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body &&
      document.activeElement !== document.documentElement
        ? document.activeElement
        : null;
    const body = document.body;
    const changed: {
      readonly element: HTMLElement;
      readonly inert: boolean;
      readonly ariaHidden: string | null;
    }[] = [];
    for (const child of Array.from(body.children)) {
      if (!(child instanceof HTMLElement)) continue;
      if (dialogRef.current?.contains(child)) continue;
      if (child.hasAttribute("data-feedback-portal")) continue;
      changed.push({
        element: child,
        inert: child.inert,
        ariaHidden: child.getAttribute("aria-hidden"),
      });
      child.inert = true;
      child.setAttribute("aria-hidden", "true");
    }
    const backdrop = backdropRef.current;
    const unlockScroll = backdrop === null ? null : lockDocumentScroll(backdrop);
    return () => {
      for (const { element, inert, ariaHidden } of changed) {
        element.inert = inert;
        if (ariaHidden === null) element.removeAttribute("aria-hidden");
        else element.setAttribute("aria-hidden", ariaHidden);
      }
      unlockScroll?.();
      const fallback = fallbackFocusRef.current?.current ?? null;
      const target = isUsableFocusTarget(previous)
        ? previous
        : isUsableFocusTarget(fallback)
          ? fallback
          : null;
      target?.focus({ preventScroll: true });
    };
  }, [mounted]);

  useEffect(() => {
    if (!mounted) return;
    const focusTarget =
      initialFocusRef?.current ?? dialogRef.current?.querySelector<HTMLElement>(FOCUSABLE);
    (focusTarget ?? dialogRef.current)?.focus({ preventScroll: true });
  }, [mounted, initialFocusRef]);

  useEffect(() => {
    if (!mounted) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (busy) return;
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (dialog === null) return;
      const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (element) => element.tabIndex !== -1 && !element.closest("[inert]"),
      );
      if (items.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      if (active === first && event.shiftKey) {
        event.preventDefault();
        last.focus();
      } else if (active === last && !event.shiftKey) {
        event.preventDefault();
        first.focus();
      } else if (!dialog.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mounted, busy, onClose]);

  if (!mounted) return null;
  return createPortal(
    <div
      ref={backdropRef}
      className={styles.backdrop}
      data-feedback-portal
      onMouseDown={(event) => {
        if (event.target !== event.currentTarget || busy) return;
        // Sem isto o navegador foca o body depois que o diálogo sai, perdendo o retorno de foco.
        event.preventDefault();
        onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description !== undefined ? descriptionId : undefined}
        className={styles.dialog}
        tabIndex={-1}
        data-testid={testId}
      >
        <header className={styles.head}>
          <div className={styles.headCopy}>
            <p className={styles.kicker}>Riftbound Trainer</p>
            <h2 id={titleId} className={styles.title}>
              {title}
            </h2>
            {description !== undefined ? (
              <p id={descriptionId} className={styles.description}>
                {description}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            className={styles.close}
            aria-label="Close dialog"
            disabled={busy}
            onClick={onClose}
          >
            <X aria-hidden="true" size={18} strokeWidth={1.9} />
          </button>
        </header>
        <div className={styles.body} data-feedback-body>
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
