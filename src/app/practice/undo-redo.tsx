"use client";

/**
 * Desfazer/refazer do modo prática (#122) e a timeline do histórico (#281): os
 * botões de Undo/Redo, a posição dos passos (`3 / 8`) que abre a lista de
 * passos do histórico, e os atalhos Ctrl/Cmd+Z e Ctrl/Cmd+Shift+Z. O controller
 * decide o que é um passo (volta ao último intent do jogador humano, e leva
 * junto as respostas do bot); aqui só se apresenta. Fora do modo prática
 * (`enabled={false}`, a F7 online) nada aparece e os atalhos ficam soltos.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Seat } from "@/lib/sim/engine";
import { useHistory, useMatchController, useUndoRedo, useView } from "@/lib/sim/client/react";
import { historyTimeline } from "./turn-log-model";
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
  /** The seat whose view names the timeline lines (defaults to the controller's viewer). */
  readonly viewer?: Seat;
  /** The bot seat, or null in hot-seat. */
  readonly bot?: Seat | null;
}

export function UndoRedoControls({ enabled = true, viewer, bot = null }: UndoRedoControlsProps) {
  const controller = useMatchController();
  const { canUndo, canRedo, undo, redo } = useUndoRedo();
  const history = useHistory();
  const view = useView(viewer);
  const [notice, setNotice] = useState("");
  const [open, setOpen] = useState(false);
  const groupRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const who = viewer ?? controller.viewer;
  // The remote online practice room only offers sequential Undo/Redo (no
  // random-access step jump), so it hides the local timeline popover.
  const showHistory = controller.online !== true;
  const timeline = useMemo(
    () =>
      historyTimeline(history, {
        view,
        defs: controller.defs,
        viewer: who,
        bot,
      }),
    [history, view, controller.defs, who, bot],
  );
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

  useEffect(() => {
    if (!enabled || !open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      toggleRef.current?.focus();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (groupRef.current?.contains(event.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [enabled, open]);

  useEffect(() => {
    if (!open) return;
    const panel = timelineRef.current;
    if (!panel) return;
    const target =
      panel.querySelector<HTMLButtonElement>('[aria-current="step"]') ??
      panel.querySelector<HTMLButtonElement>("button");
    target?.focus();
  }, [open]);

  if (!enabled) return null;
  const goTo = (index: number) => {
    const step = timeline.find((item) => item.index === index);
    if (controller.goToStep(index) && step) setNotice(`Moved to ${step.title}.`);
  };
  return (
    <div
      className={styles.group}
      role="group"
      aria-label="History"
      data-testid="undo-redo"
      ref={groupRef}
    >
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
      {showHistory ? (
        <button
          type="button"
          ref={toggleRef}
          className={styles.historyButton}
          data-testid="history-toggle"
          aria-label={`History, step ${history.position} of ${history.total}`}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls="history-timeline"
          title="Match history"
          onClick={() => setOpen((value) => !value)}
        >
          <span className={styles.position} data-testid="history-position">
            {history.position} / {history.total}
          </span>
        </button>
      ) : null}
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
      {showHistory && open ? (
        <div
          ref={timelineRef}
          id="history-timeline"
          className={styles.popover}
          role="dialog"
          aria-label="Match history"
          data-testid="history-timeline"
        >
          {timeline.length === 0 ? (
            <p className={styles.empty}>No moves yet.</p>
          ) : (
            <ol className={styles.timeline}>
              {timeline.map((step) => (
                <li key={step.index}>
                  <button
                    type="button"
                    className={styles.step}
                    data-step-index={step.index}
                    data-state={step.current ? "current" : step.applied ? "applied" : "future"}
                    aria-current={step.current ? "step" : undefined}
                    onClick={() => goTo(step.index)}
                  >
                    <span className={styles.stepHead}>
                      <span className={styles.stepTitle}>{step.title}</span>
                      {step.current ? <span className={styles.stepBadge}>Current</span> : null}
                    </span>
                    <span className={styles.stepSummary}>{step.summary}</span>
                    {step.detail ? <span className={styles.stepDetail}>{step.detail}</span> : null}
                  </button>
                </li>
              ))}
            </ol>
          )}
        </div>
      ) : null}
      <span className={styles.notice} aria-live="polite">
        {notice}
      </span>
    </div>
  );
}
