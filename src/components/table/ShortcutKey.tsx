"use client";

import { shortcutKeyLabel, type ShortcutId } from "./shortcuts";
import styles from "./shortcuts.module.css";

export interface ShortcutKeyProps {
  readonly shortcut: ShortcutId;
  /** Option number for a numbered decision option (1–9). */
  readonly option?: number;
  readonly className?: string;
}

/**
 * The key hint that lives inside its button. Empty in the DOM: the label is
 * drawn from `data-key` and only with a mouse/keyboard, so the button's name
 * and text stay unchanged (and phones stay identical).
 */
export function ShortcutKey({ shortcut, option, className }: ShortcutKeyProps) {
  const key = option === undefined ? shortcutKeyLabel(shortcut) : String(option);
  return (
    <kbd
      className={className === undefined ? styles.key : `${styles.key} ${className}`}
      data-key={key}
      data-shortcut-key={shortcut}
      aria-hidden="true"
    />
  );
}

/** The same kbd look for the "?" list, where the key is real text. */
export function ShortcutListKey({ children }: { readonly children: string }) {
  return <kbd className={styles.listKey}>{children}</kbd>;
}
