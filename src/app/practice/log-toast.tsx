"use client";

/**
 * Aviso da última jogada do bot para leitor de tela (#1343/#1358): a região viva
 * fica montada e anuncia a linha nova por alguns segundos no celular deitado.
 * O aviso visual saiu: no celular a faixa do bot já mostra a linha.
 */

import { useEffect, useState } from "react";
import type { Seat } from "@/lib/sim/engine";
import { useView } from "@/lib/sim/client/react";
import { botActionText, lastBotAction, useLoggedActions } from "./turn-log";
import styles from "./log-toast.module.css";

/** How long the live region keeps the bot's line (ms). */
export const TOAST_MS = 4000;

export function LogToast({
  viewer,
  bot,
  logOpen,
}: {
  readonly viewer: Seat;
  readonly bot: Seat;
  readonly logOpen: boolean;
}) {
  const last = lastBotAction(useLoggedActions(viewer, bot), bot);
  const text = botActionText(last, bot);
  const index = last?.index ?? null;
  // The history that exists on arrival is not news: only a later action is announced.
  const [seen, setSeen] = useState(index);
  // With the log open the line is already in front of the player: it counts as seen.
  // The setup prompt (#606) already says what the bot did: nothing to announce over it.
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
  return (
    /* #1343: on a landscape phone the visual toast covered the opponent's Base
        and the target toast. Only the live region stays mounted, so the text is
        announced and the Log keeps the line. */
    <p
      aria-live="polite"
      aria-atomic="true"
      className={styles.srStatus}
      data-testid="log-toast-status"
    >
      {fresh && text !== undefined ? <>Bot {text}</> : null}
    </p>
  );
}
