"use client";

/**
 * #1286: the single keydown listener of the match. It resolves keys through
 * the pure registry (`shortcuts.ts`) and acts on the real controls already on
 * screen: the active primary action, the open decision's Confirm / numbered
 * option, Undo/Redo where the control exists, the Decision minimize/reopen,
 * the online response window and the "?" list. Legality is never re-derived:
 * disabled controls (or no control) mean the key does nothing.
 *
 * Navigation mode (#1286 review): Tab/Shift+Tab/arrows mean keyboard; a
 * `pointerdown` means mouse (initial value is mouse); shortcut keys and
 * programmatic focus never change it. With the mouse, Space belongs to the
 * listener even when a button has focus and is prevented on keyup so Firefox
 * does not click the focused control; Enter confirms only while a clickable
 * `[data-shortcut="confirm"]` exists (otherwise it stays the browser's, as in
 * keyboard mode, and the focused button activates itself in both modes, End
 * Turn included). A held Enter on a focused End Turn is always prevented. With
 * the keyboard the focused button activates itself once. Space never takes End
 * Turn through the table shortcut, and only activates End Turn natively when
 * the player reached that button by Tab.
 *
 * Guards: held keys, IME, text fields, any other modal (Setup, Leave, bug
 * report, preview, result) and the response window's own Space/M. The 500ms
 * Center band lock is respected: the shortcut clicks the real button.
 */

import { useEffect, useRef } from "react";
import { useUndoRedo } from "@/lib/sim/client/react";
import {
  isActivationTarget,
  isEditableTarget,
  shortcutForEvent,
  type ShortcutCommand,
} from "./shortcuts";

export interface MatchShortcutOptions {
  /** Undo/Redo exist on this screen (practice, or the online practice room). */
  readonly undoEnabled: boolean;
  readonly finished: boolean;
  /** Setup, Leave or the bug report is open (desktop Setup is not aria-modal). */
  readonly blocked: boolean;
  readonly shortcutsOpen: boolean;
  readonly onOpenShortcuts: () => void;
  readonly onCloseShortcuts: () => void;
}

type NavigationMode = "mouse" | "keyboard";

const NAVIGATION_KEYS = new Set(["Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);
const RESPONSE_OPEN_GUARD_MS = 500;

function otherModalOpen(): boolean {
  return (
    document.querySelector('[role="dialog"][aria-modal="true"]') !== null ||
    document.querySelector('[data-testid="card-preview-backdrop"]') !== null
  );
}

function clickable(selector: string): HTMLButtonElement | null {
  const button = document.querySelector<HTMLButtonElement>(selector);
  if (button === null || button.disabled) return null;
  return button;
}

function runCommand(
  command: ShortcutCommand,
  options: {
    readonly undoEnabled: boolean;
    readonly finished: boolean;
    readonly canUndo: boolean;
    readonly canRedo: boolean;
    readonly undo: () => boolean;
    readonly redo: () => boolean;
    readonly onOpenShortcuts: () => void;
  },
): boolean {
  switch (command.id) {
    case "main": {
      const button = clickable('[data-testid="match-table"] [data-testid="chain-action"]');
      if (button === null) return false;
      const kind = button.getAttribute("data-kind");
      if (kind !== "passPriority" && kind !== "passFocus") return false;
      button.click();
      return true;
    }
    case "hold": {
      const button = clickable('[data-testid="match-table"] [data-testid="chain-action"]');
      if (button === null || button.getAttribute("data-kind") !== "hold") return false;
      button.click();
      return true;
    }
    case "endTurn": {
      const button = clickable('[data-testid="match-table"] [data-testid="chain-action"]');
      if (button === null || button.getAttribute("data-kind") !== "endTurn") return false;
      button.click();
      return true;
    }
    case "confirm": {
      const button = clickable('[data-shortcut="confirm"]');
      if (button === null) return false;
      button.click();
      return true;
    }
    case "option": {
      const button = clickable(`[data-shortcut-option="${command.number}"]`);
      if (button === null) return false;
      button.click();
      return true;
    }
    case "undo":
    case "redo": {
      if (!options.undoEnabled || options.finished) return false;
      if (command.id === "undo") {
        if (!options.canUndo) return false;
        return options.undo();
      }
      if (!options.canRedo) return false;
      return options.redo();
    }
    case "minimize": {
      const responsePill = clickable('[data-testid="response-pill"]');
      if (responsePill !== null) {
        responsePill.click();
        return true;
      }
      const reopen = clickable('[data-shortcut-control="reopen"]');
      if (reopen !== null) {
        reopen.click();
        return true;
      }
      const minimize = clickable('[data-shortcut-control="minimize"]');
      if (minimize === null) return false;
      minimize.click();
      return true;
    }
    case "help": {
      options.onOpenShortcuts();
      return true;
    }
    default:
      return false;
  }
}

export function useMatchShortcuts({
  undoEnabled,
  finished,
  blocked,
  shortcutsOpen,
  onOpenShortcuts,
  onCloseShortcuts,
}: MatchShortcutOptions): void {
  const { canUndo, canRedo, undo, redo } = useUndoRedo();
  const navigationRef = useRef<NavigationMode>("mouse");
  const focusViaTabRef = useRef(false);
  const pendingKeyboardNavRef = useRef(false);
  const pendingNavTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ownedSpaceRef = useRef(false);
  useEffect(() => {
    const clearPendingNav = () => {
      if (pendingNavTimerRef.current !== null) {
        clearTimeout(pendingNavTimerRef.current);
        pendingNavTimerRef.current = null;
      }
    };
    const onPointerDown = () => {
      navigationRef.current = "mouse";
      focusViaTabRef.current = false;
      pendingKeyboardNavRef.current = false;
      clearPendingNav();
    };
    const onFocusIn = () => {
      const fromKeyboard = pendingKeyboardNavRef.current && navigationRef.current === "keyboard";
      focusViaTabRef.current = fromKeyboard;
      pendingKeyboardNavRef.current = false;
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key !== " " && event.key !== "Spacebar") return;
      if (!ownedSpaceRef.current) return;
      ownedSpaceRef.current = false;
      event.preventDefault();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (NAVIGATION_KEYS.has(event.key)) {
        navigationRef.current = "keyboard";
        pendingKeyboardNavRef.current = true;
        clearPendingNav();
        pendingNavTimerRef.current = setTimeout(() => {
          pendingKeyboardNavRef.current = false;
          pendingNavTimerRef.current = null;
        }, 0);
      }
      if (
        event.key === "Enter" &&
        event.repeat &&
        event.target instanceof Element &&
        event.target.closest('[data-testid="chain-action"]')?.getAttribute("data-kind") ===
          "endTurn"
      ) {
        event.preventDefault();
        return;
      }
      if (event.defaultPrevented) return;
      const command = shortcutForEvent({
        key: event.key,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        repeat: event.repeat,
        isComposing: event.isComposing,
        keyCode: event.keyCode,
      });
      if (command === null) return;
      if (isEditableTarget(event.target)) return;
      const commandOptions = {
        undoEnabled,
        finished,
        canUndo,
        canRedo,
        undo,
        redo,
        onOpenShortcuts,
      };
      // The modified Undo/Redo of the practice controls stay live behind the
      // response window (and the other overlays), as they were before #1286.
      const modifiedHistory =
        (command.id === "undo" || command.id === "redo") && (event.ctrlKey || event.metaKey);
      if (modifiedHistory) {
        if (runCommand(command, commandOptions)) event.preventDefault();
        return;
      }
      if (shortcutsOpen) {
        if (command.id === "help") {
          event.preventDefault();
          onCloseShortcuts();
        }
        return;
      }
      if (blocked) return;
      if (document.querySelector('[data-testid="card-preview-backdrop"]') !== null) return;
      const responseDialog = document.querySelector<HTMLElement>('[data-testid="response-dialog"]');
      if (responseDialog !== null) {
        if (command.id === "main") {
          if (navigationRef.current === "keyboard" && isActivationTarget(event.target)) return;
          event.preventDefault();
          ownedSpaceRef.current = true;
          const openedAt = Number(responseDialog.getAttribute("data-opened-at"));
          if (
            Number.isFinite(openedAt) &&
            openedAt > 0 &&
            Date.now() - openedAt < RESPONSE_OPEN_GUARD_MS
          ) {
            return;
          }
          clickable('[data-testid="response-pass"]')?.click();
          return;
        }
        if (command.id === "minimize") {
          event.preventDefault();
          clickable('[data-testid="response-minimize"]')?.click();
        }
        return;
      }
      if (otherModalOpen()) return;
      const activation = isActivationTarget(event.target);
      if (command.id === "main") {
        if (activation) {
          if (navigationRef.current === "keyboard") {
            if (!focusViaTabRef.current) {
              const chainAction =
                event.target instanceof Element
                  ? event.target.closest('[data-testid="chain-action"]')
                  : null;
              if (chainAction !== null && chainAction.getAttribute("data-kind") === "endTurn") {
                event.preventDefault();
                ownedSpaceRef.current = true;
                return;
              }
            }
            return;
          }
        }
        event.preventDefault();
        ownedSpaceRef.current = true;
        runCommand(command, commandOptions);
        return;
      }
      if (command.id === "confirm") {
        const confirm = clickable('[data-shortcut="confirm"]');
        if (confirm === null) return;
        if (activation && navigationRef.current === "keyboard") return;
        event.preventDefault();
        confirm.click();
        return;
      }
      if (runCommand(command, commandOptions)) event.preventDefault();
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("focusin", onFocusIn, true);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      clearPendingNav();
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("focusin", onFocusIn, true);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [
    undoEnabled,
    finished,
    blocked,
    shortcutsOpen,
    onOpenShortcuts,
    onCloseShortcuts,
    canUndo,
    canRedo,
    undo,
    redo,
  ]);
}
