/**
 * #1286: the single keyboard-shortcut registry of the match screen. Pure data
 * and key resolution (no React/DOM), used by the one listener, by the key hints
 * inside the buttons and by the "?" shortcut list.
 */

export type ShortcutId =
  "main" | "hold" | "endTurn" | "confirm" | "option" | "undo" | "redo" | "minimize" | "help";

export interface ShortcutDefinition {
  readonly id: ShortcutId;
  /** Short label shown inside the button that triggers it (when it has one). */
  readonly keyHint: string;
  /** Full key name shown in the "?" list. */
  readonly keys: string;
  /** What it does, in player words, for the "?" list. */
  readonly label: string;
  /** ARIA keyshortcuts value for the control that triggers it. */
  readonly ariaKeys: string;
}

/** The one table: order is the order of the "?" list. */
export const SHORTCUTS: readonly ShortcutDefinition[] = Object.freeze([
  Object.freeze({
    id: "main",
    keyHint: "Space",
    keys: "Space",
    label: "Resolve, Pass or Pass Focus (the main action, never End Turn)",
    ariaKeys: "Space",
  }),
  Object.freeze({
    id: "hold",
    keyHint: "H",
    keys: "H",
    label: "Hold: stop your Chain from resolving by itself (Auto resolve: Hold)",
    ariaKeys: "H",
  }),
  Object.freeze({
    id: "endTurn",
    keyHint: "E",
    keys: "E",
    label: "End Turn",
    ariaKeys: "E",
  }),
  Object.freeze({
    id: "confirm",
    keyHint: "Enter",
    keys: "Enter",
    label: "Confirm the open decision",
    ariaKeys: "Enter",
  }),
  Object.freeze({
    id: "option",
    keyHint: "1–9",
    keys: "1–9",
    label: "Choose an option (Yes is 1, No is 2)",
    ariaKeys: "1 2 3 4 5 6 7 8 9",
  }),
  Object.freeze({
    id: "undo",
    keyHint: "Z",
    keys: "Z or Ctrl/Cmd+Z",
    label: "Undo",
    ariaKeys: "Z Control+Z Meta+Z",
  }),
  Object.freeze({
    id: "redo",
    keyHint: "Shift+Z",
    keys: "Shift+Z or Ctrl/Cmd+Shift+Z",
    label: "Redo",
    ariaKeys: "Shift+Z Control+Shift+Z Meta+Shift+Z",
  }),
  Object.freeze({
    id: "minimize",
    keyHint: "M",
    keys: "M",
    label: "Minimize or reopen the Decision",
    ariaKeys: "M",
  }),
  Object.freeze({
    id: "help",
    keyHint: "?",
    keys: "?",
    label: "Show or hide this shortcut list",
    ariaKeys: "?",
  }),
] satisfies readonly ShortcutDefinition[]);

export const SHORTCUTS_BY_ID: Readonly<Record<ShortcutId, ShortcutDefinition>> = Object.freeze(
  Object.fromEntries(SHORTCUTS.map((entry) => [entry.id, entry])) as Record<
    ShortcutId,
    ShortcutDefinition
  >,
);

export function shortcutDefinition(id: ShortcutId): ShortcutDefinition {
  return SHORTCUTS_BY_ID[id];
}

export function shortcutKeyLabel(id: ShortcutId): string {
  return SHORTCUTS_BY_ID[id].keyHint;
}

export function shortcutAriaKeys(id: ShortcutId): string {
  return SHORTCUTS_BY_ID[id].ariaKeys;
}

export type ShortcutCommand =
  | { readonly id: "main" }
  | { readonly id: "hold" }
  | { readonly id: "endTurn" }
  | { readonly id: "confirm" }
  | { readonly id: "option"; readonly number: number }
  | { readonly id: "undo" }
  | { readonly id: "redo" }
  | { readonly id: "minimize" }
  | { readonly id: "help" };

export interface ShortcutKeyEvent {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly repeat: boolean;
  readonly isComposing?: boolean;
  readonly keyCode?: number;
}

/** No shortcut fires while held, while an IME composes or with Alt/extra modifiers. */
export function shortcutForEvent(event: ShortcutKeyEvent): ShortcutCommand | null {
  if (event.repeat) return null;
  if (event.isComposing === true || event.keyCode === 229) return null;
  if (event.altKey) return null;
  const key = event.key;
  if (key.toLowerCase() === "z" && (key === "z" || key === "Z")) {
    return event.shiftKey ? { id: "redo" } : { id: "undo" };
  }
  if (event.ctrlKey || event.metaKey) return null;
  if (key === "?") return { id: "help" };
  if (event.shiftKey) return null;
  if (key === " " || key === "Spacebar") return { id: "main" };
  if (key === "Enter") return { id: "confirm" };
  if (key === "h" || key === "H") return { id: "hold" };
  if (key === "e" || key === "E") return { id: "endTurn" };
  if (key === "m" || key === "M") return { id: "minimize" };
  if (/^[1-9]$/.test(key)) return { id: "option", number: Number(key) };
  return null;
}

const NON_TEXT_INPUT_TYPES = new Set([
  "checkbox",
  "radio",
  "button",
  "submit",
  "reset",
  "image",
  "range",
  "color",
  "file",
  "hidden",
]);

/** A text field keeps its own keys (including its own undo); toggles and buttons do not. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (
    target.closest(
      "textarea, select, [contenteditable=''], [contenteditable='true'], [contenteditable]:not([contenteditable='false'])",
    ) !== null
  ) {
    return true;
  }
  const input = target.closest("input");
  if (input instanceof HTMLInputElement) {
    return !NON_TEXT_INPUT_TYPES.has((input.type || "text").toLowerCase());
  }
  return target.closest("[role='textbox']") !== null;
}

/**
 * Space and Enter belong to the focused control: a focused button or link
 * activates itself, never the table's action, so there is no double action.
 */
export function isActivationTarget(target: EventTarget | null): boolean {
  if (typeof Element === "undefined" || !(target instanceof Element)) return false;
  return (
    target.closest(
      "button, a[href], summary, [role='button'], [role='link'], input, select, textarea",
    ) !== null
  );
}
