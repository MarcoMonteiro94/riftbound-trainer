"use client";

/**
 * No celular o log fica numa folha fechada (#121): quando o bot age, a sua
 * última linha aparece por alguns segundos como um toast; tocar nele abre o log.
 * Na mesa larga o log já está sempre à vista e o toast some por CSS.
 */

import { useEffect, useState } from "react";
import type { Seat } from "@/lib/sim/engine";
import { useView } from "@/lib/sim/client/react";
import { botActionText, lastBotAction, useLoggedActions } from "./turn-log";
import styles from "./log-toast.module.css";

/** How long the toast stays up (ms). */
export const TOAST_MS = 4000;

export function LogToast({
  viewer,
  bot,
  logOpen,
  onOpen,
}: {
  readonly viewer: Seat;
  readonly bot: Seat;
  readonly logOpen: boolean;
  readonly onOpen: () => void;
}) {
  const last = lastBotAction(useLoggedActions(viewer, bot), bot);
  const text = botActionText(last, bot);
  const index = last?.index ?? null;
  // The history that exists on arrival is not news: only a later action toasts.
  const [seen, setSeen] = useState(index);
  // With the log open the line is already in front of the player: it counts as seen.
  // The setup prompt (#606) already says what the bot did: no toast over it.
  // Nor over the result (#684): the popover already says who won.
  const view = useView(viewer);
  const phase = view.turn.phase;
  const inSetup =
    phase === "battlefield" || phase === "turnOrder" || view.status.kind === "finished";
  if ((logOpen || inSetup) && index !== seen) setSeen(index);
  const fresh = index !== seen && text !== undefined && !logOpen && !inSetup;
  useEffect(() => {
    if (index === seen || logOpen || inSetup) return;
    const timer = setTimeout(() => setSeen(index), TOAST_MS);
    return () => clearTimeout(timer);
  }, [index, seen, logOpen, inSetup]);
  const content = (
    <>
      <span className={styles.label}>Bot</span> {text}
    </>
  );
  return (
    <>
      {fresh ? (
        <button
          type="button"
          className={styles.toast}
          aria-controls="practice-turn-log"
          data-testid="log-toast"
          onClick={() => {
            setSeen(index);
            onOpen();
          }}
        >
          {content}
        </button>
      ) : null}
      {/* #1343: on a landscape phone the toast would cover the opponent's Base
          and the target toast. The visual toast stays out; the live region stays
          mounted so the text is announced and the Log keeps the line. */}
      <p
        aria-live="polite"
        aria-atomic="true"
        className={styles.srStatus}
        data-testid="log-toast-status"
      >
        {fresh ? content : null}
      </p>
    </>
  );
}
