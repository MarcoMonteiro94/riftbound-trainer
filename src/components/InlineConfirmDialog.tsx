"use client";

import {
  useEffect,
  useId,
  useRef,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import styles from "./inline-confirm-dialog.module.css";

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface InlineConfirmDialogProps {
  /** Accessible name of the confirmation ("Confirm concede"). */
  readonly label: string;
  readonly testId: string;
  /** The destructive question shown above the actions. */
  readonly message: ReactNode;
  readonly keepLabel?: string;
  readonly confirmLabel: string;
  readonly keepTestId?: string;
  readonly confirmTestId?: string;
  readonly confirmDisabled?: boolean;
  /** A second destructive choice, before the main one ("Concede game"). */
  readonly alternative?: { readonly label: string; readonly onSelect: () => void };
  readonly error?: string | null;
  readonly onKeep: () => void;
  readonly onConfirm: () => void;
  /** The control that opened the confirmation; focus returns to it on close. */
  readonly returnFocusRef?: RefObject<HTMLElement | null>;
}

/**
 * #1186: compact destructive confirmation with modal dialog semantics. The
 * card stays inline-styled, but the rest of the app is inert/aria-hidden,
 * focus is trapped on the actions (Keep playing first) and returns to the
 * trigger on close (Keep playing, Escape or a backdrop click).
 */
export function InlineConfirmDialog({
  label,
  testId,
  message,
  keepLabel = "Keep playing",
  confirmLabel,
  keepTestId,
  confirmTestId,
  confirmDisabled = false,
  alternative,
  error = null,
  onKeep,
  onConfirm,
  returnFocusRef,
}: InlineConfirmDialogProps) {
  const messageId = useId();
  const keepRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const onKeepRef = useRef(onKeep);
  useEffect(() => {
    onKeepRef.current = onKeep;
  }, [onKeep]);
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  useEffect(() => {
    if (!mounted) return;
    const dialog = dialogRef.current;
    const overlay = backdropRef.current;
    if (dialog === null || overlay === null) return;
    const active = document.activeElement;
    const requested = returnFocusRef?.current ?? null;
    const opener =
      requested !== null && requested !== document.body && requested !== document.documentElement
        ? requested
        : active instanceof HTMLElement &&
            active !== document.body &&
            active !== document.documentElement
          ? active
          : null;
    const changes: Array<{
      readonly element: HTMLElement;
      readonly hadInert: boolean;
      readonly ariaHidden: string | null;
    }> = [];
    const hidden = new Set<HTMLElement>();
    const hide = (element: HTMLElement) => {
      if (element === overlay || element.contains(overlay) || hidden.has(element)) return;
      hidden.add(element);
      changes.push({
        element,
        hadInert: element.hasAttribute("inert"),
        ariaHidden: element.getAttribute("aria-hidden"),
      });
      element.inert = true;
      element.setAttribute("inert", "");
      element.setAttribute("aria-hidden", "true");
    };
    let node: HTMLElement | null = overlay;
    while (node !== null && node !== document.body) {
      const parent: HTMLElement | null = node.parentElement;
      if (parent === null) break;
      for (const child of Array.from(parent.children)) {
        if (child instanceof HTMLElement && child !== node) hide(child);
      }
      node = parent;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onKeepRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (element) =>
          element.tabIndex !== -1 &&
          !element.hasAttribute("disabled") &&
          !element.closest("[inert]"),
      );
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const current = document.activeElement;
      if (!(current instanceof HTMLElement) || !dialog.contains(current)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus({ preventScroll: true });
        return;
      }
      if (event.shiftKey && current === first) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!event.shiftKey && current === last) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    keepRef.current?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      for (const change of changes) {
        if (!change.hadInert) {
          change.element.inert = false;
          change.element.removeAttribute("inert");
        }
        if (change.ariaHidden === null) change.element.removeAttribute("aria-hidden");
        else change.element.setAttribute("aria-hidden", change.ariaHidden);
      }
      if (
        opener !== null &&
        opener.isConnected &&
        !opener.hasAttribute("inert") &&
        !(opener as HTMLButtonElement).disabled &&
        opener.getAttribute("aria-disabled") !== "true" &&
        (document.documentElement.clientWidth === 0 || opener.getClientRects().length > 0)
      ) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [mounted, returnFocusRef]);
  if (!mounted) return null;
  const content = (
    <div
      ref={backdropRef}
      className={styles.backdrop}
      data-inline-confirm-backdrop
      onClick={(event) => {
        if (event.target === event.currentTarget) onKeepRef.current();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        aria-describedby={messageId}
        className={styles.card}
        data-testid={testId}
      >
        <p id={messageId}>{message}</p>
        <div className={styles.actions}>
          <button
            type="button"
            ref={keepRef}
            className={styles.keep}
            data-testid={keepTestId}
            onClick={onKeep}
          >
            {keepLabel}
          </button>
          {alternative === undefined ? null : (
            <button
              type="button"
              className={styles.confirm}
              disabled={confirmDisabled}
              onClick={alternative.onSelect}
            >
              {alternative.label}
            </button>
          )}
          <button
            type="button"
            className={styles.confirm}
            data-testid={confirmTestId}
            disabled={confirmDisabled}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
        {error !== null && error !== "" ? (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
  const target =
    typeof document === "undefined"
      ? null
      : document.querySelector<HTMLElement>('[data-testid="match-table"]');
  return target !== null ? createPortal(content, target) : content;
}
