"use client";

/**
 * Desfazer/refazer do modo prática (#122): dois botões no cabeçalho da mesa e
 * os atalhos Ctrl/Cmd+Z (desfazer) e Ctrl/Cmd+Shift+Z (refazer). O controller
 * decide o que é desfazer (volta ao último intent do jogador humano, e leva
 * junto as respostas do bot); aqui só se apresenta. Fora do modo prática
 * (`enabled={false}`, a F7 online) nada aparece e os atalhos ficam soltos.
 */

import { useCallback, useEffect, useState } from "react";
import { useUndoRedo } from "@/lib/sim/client/react";
import styles from "./undo-redo.module.css";

/** Which history action a key press asks for, or `null`. Pure, for tests. */
export function shortcutAction(event: {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
}): "undo" | "redo" | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
  if (event.key.toLowerCase() !== "z") return null;
  return event.shiftKey ? "redo" : "undo";
}

/** A field that has its own undo: the shortcut belongs to the browser there. */
function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
}

export interface UndoRedoControlsProps {
  /** False outside practice mode: renders nothing and binds no shortcut. */
  readonly enabled?: boolean;
}

export function UndoRedoControls({ enabled = true }: UndoRedoControlsProps) {
  const { canUndo, canRedo, undo, redo } = useUndoRedo();
  const [notice, setNotice] = useState("");
  const run = useCallback(
    (action: "undo" | "redo") => {
      if (action === "undo" ? !canUndo : !canRedo) return;
      const done = action === "undo" ? undo() : redo();
      if (done) setNotice(action === "undo" ? "Undid your last move." : "Redid the move.");
    },
    [canUndo, canRedo, undo, redo],
  );

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const action = shortcutAction(event);
      if (!action || event.defaultPrevented || isEditable(event.target)) return;
      event.preventDefault();
      run(action);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled, run]);

  if (!enabled) return null;
  return (
    <div className={styles.group} role="group" aria-label="History" data-testid="undo-redo">
      <button
        type="button"
        className={styles.button}
        disabled={!canUndo}
        aria-label="Undo"
        aria-keyshortcuts="Control+Z Meta+Z"
        title="Undo (Ctrl+Z)"
        onClick={() => run("undo")}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18">
          <path
            d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          />
        </svg>
        <span className={styles.label}>Undo</span>
      </button>
      <button
        type="button"
        className={styles.button}
        disabled={!canRedo}
        aria-label="Redo"
        aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z"
        title="Redo (Ctrl+Shift+Z)"
        onClick={() => run("redo")}
      >
        <span className={styles.label}>Redo</span>
        <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18">
          <path
            d="m15 14 5-5-5-5m5 5H9.5a5.5 5.5 0 0 0 0 11H13"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          />
        </svg>
      </button>
      <span className={styles.notice} aria-live="polite">
        {notice}
      </span>
    </div>
  );
}
