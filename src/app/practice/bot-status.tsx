"use client";

/**
 * O estado do bot na mesa (#132): "Bot is thinking…" enquanto ele escolhe e a
 * sua última ação em destaque (a mesma linha do log). Também mostra uma falha
 * do bot em vez de deixar a partida parada sem explicação.
 */

import { useEffect, useState } from "react";
import type { GameState, Seat } from "@/lib/sim/engine";
import {
  useBotDeadline,
  useBotError,
  useBotThinking,
  useMatchController,
  useView,
} from "@/lib/sim/client/react";
import { botActionText, useLoggedActions } from "./turn-log";
import { useAutoResolve } from "./auto-resolve-control";
import styles from "./bot-status.module.css";

/** The slot when the bot has nothing of its own to show: whose turn it is, or the setup. */
export function botIdleText(view: GameState, viewer: Seat): string {
  const { phase, turnPlayer } = view.turn;
  if (view.status.kind === "finished") return "Game over.";
  if (
    phase === "battlefield" ||
    phase === "turnOrder" ||
    phase === "mulligan" ||
    phase === "ready"
  ) {
    return "Setting up the game.";
  }
  return turnPlayer === viewer ? "Your turn." : "Bot's turn.";
}

/** How long the bot thinks before "Bot is thinking…" shows (#669). */
export const THINKING_DELAY_MS = 1_000;

export interface BotStatusProps {
  readonly viewer: Seat;
  readonly bot: Seat;
  /** The bot plays without the pause between actions (#276). */
  readonly skipAnimation?: boolean;
  readonly onSkipAnimationChange?: (skip: boolean) => void;
}

export function BotStatus({
  viewer,
  bot,
  skipAnimation = false,
  onSkipAnimationChange,
}: BotStatusProps) {
  const controller = useMatchController();
  // The choice lives in Setup (#1296); this strip is always mounted against the bot.
  const [autoResolve] = useAutoResolve();
  useEffect(() => {
    controller.setAutoResolveMode(autoResolve);
  }, [controller, autoResolve]);
  const thinking = useBotThinking();
  const deadline = useBotDeadline();
  const error = useBotError();
  // #669: the indicator waits 1s, so a quick move (a single legal option) doesn't flash it.
  const [shownFor, setShownFor] = useState<number | null>(null);
  useEffect(() => {
    if (!thinking || deadline === null) return;
    const handle = setTimeout(() => setShownFor(deadline), THINKING_DELAY_MS);
    return () => clearTimeout(handle);
  }, [thinking, deadline]);
  const showThinking = thinking && deadline !== null && shownFor === deadline;
  const [countdown, setCountdown] = useState<{ deadline: number; seconds: number } | null>(null);
  useEffect(() => {
    if (!thinking || deadline === null) return;
    const update = () =>
      setCountdown({
        deadline,
        seconds: Math.max(0, Math.ceil((deadline - Date.now()) / 1000)),
      });
    const first = setTimeout(update, 0);
    const handle = setInterval(update, 250);
    return () => {
      clearTimeout(first);
      clearInterval(handle);
    };
  }, [thinking, deadline]);
  const remainingSeconds =
    thinking && deadline !== null && countdown?.deadline === deadline ? countdown.seconds : null;
  // #774: the slot shows what the bot did in the current turn, nothing of the player's
  // turn or decisions, and nothing left over from the setup once the game has begun.
  const view = useView(viewer);
  const actions = useLoggedActions(viewer, bot);
  const text = botActionText(
    actions.findLast((a) => botActionText(a, bot, view.turn.number) !== undefined) ?? null,
    bot,
    view.turn.number,
  );
  const idleText = botIdleText(view, viewer);
  return (
    <div
      className={styles.status}
      data-testid="bot-status"
      data-thinking={thinking}
      data-action-hard
    >
      <div className={styles.info}>
        {error ? (
          <div className={styles.errorRow}>
            <p role="alert" className={styles.error}>
              The bot couldn&apos;t play: {error.message}
            </p>
            <button
              type="button"
              className={styles.retry}
              data-testid="bot-retry"
              onClick={() => controller.retryBot()}
            >
              Retry bot turn
            </button>
          </div>
        ) : showThinking ? (
          <p role="status" className={styles.thinking}>
            <span className={styles.dots} aria-hidden="true" />
            <span>
              Bot is thinking…
              {remainingSeconds !== null ? (
                <span data-testid="bot-countdown"> {remainingSeconds}s</span>
              ) : null}
            </span>
          </p>
        ) : (
          <p role="status" className={styles.idle}>
            {text ? (
              <>
                <span className={styles.label}>Bot&apos;s last action</span> {text}
              </>
            ) : (
              idleText
            )}
          </p>
        )}
      </div>
      {onSkipAnimationChange ? (
        <label className={styles.speed}>
          <input
            type="checkbox"
            data-testid="bot-speed-toggle"
            checked={skipAnimation}
            onChange={(event) => onSkipAnimationChange(event.target.checked)}
          />
          <span>Skip animation</span>
        </label>
      ) : null}
    </div>
  );
}
