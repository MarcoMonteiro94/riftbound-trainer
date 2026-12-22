"use client";

/**
 * #1286: the single keydown listener of the match. It resolves keys through
 * the pure registry (`shortcuts.ts`) and acts on the real controls already on
 * screen: the active primary action, the open decision's Confirm / numbered
 * option, Undo/Redo where the control exists, the Decision minimize/reopen,
 * and the "?" list. Legality is never re-derived: disabled controls (or no
 * control) mean the key does nothing.
 *
 * Guards: held keys, IME, text fields, any other modal (Setup, Leave, bug
 * report, preview, response, result) and Space/Enter on a focused control.
 */

import { useEffect } from "react";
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

/**
 * A deliberate keyboard press is not a stale pointer click: mark the click so
 * the Center band's 500ms pointer lock lets it through at once.
 */
function pressWithKeyboard(button: HTMLButtonElement): void {
  const event = new MouseEvent("click", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "riftboundKeyboardShortcut", { value: true });
  button.dispatchEvent(event);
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
      pressWithKeyboard(button);
      return true;
    }
    case "endTurn": {
      const button = clickable('[data-testid="match-table"] [data-testid="chain-action"]');
      if (button === null || button.getAttribute("data-kind") !== "endTurn") return false;
      pressWithKeyboard(button);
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
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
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
      if (shortcutsOpen) {
        if (command.id === "help") {
          event.preventDefault();
          onCloseShortcuts();
        }
        return;
      }
      if (blocked || otherModalOpen()) return;
      if (isEditableTarget(event.target)) return;
      if ((command.id === "main" || command.id === "confirm") && isActivationTarget(event.target)) {
        return;
      }
      const ran = runCommand(command, {
        undoEnabled,
        finished,
        canUndo,
        canRedo,
        undo,
        redo,
        onOpenShortcuts,
      });
      if (ran) event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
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
