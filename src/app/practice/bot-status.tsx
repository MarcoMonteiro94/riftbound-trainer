"use client";

/**
 * O estado do bot na mesa (#132): "Bot is thinking…" enquanto ele escolhe e a
 * sua última ação em destaque (a mesma linha do log). Também mostra uma falha
 * do bot em vez de deixar a partida parada sem explicação.
 */

import { useEffect, useSyncExternalStore } from "react";
import type { Seat } from "@/lib/sim/engine";
import { useBotError, useBotThinking, useMatchController } from "@/lib/sim/client/react";
import { botActionText, lastBotAction, useLoggedActions } from "./turn-log";
import { AUTO_RESOLVE_CHANGE_EVENT, storeAutoResolve, storedAutoResolve } from "./practice-params";
import styles from "./bot-status.module.css";

/** "Resolve triggers automatically" (#641): saved, applied to the controller. */
function useAutoResolve(): readonly [boolean, (enabled: boolean) => void] {
  const controller = useMatchController();
  const enabled = useSyncExternalStore(
    (notify) => {
      window.addEventListener(AUTO_RESOLVE_CHANGE_EVENT, notify);
      window.addEventListener("storage", notify);
      return () => {
        window.removeEventListener(AUTO_RESOLVE_CHANGE_EVENT, notify);
        window.removeEventListener("storage", notify);
      };
    },
    storedAutoResolve,
    () => true,
  );
  useEffect(() => {
    controller.setAutoResolveTriggers(enabled);
  }, [controller, enabled]);
  return [enabled, storeAutoResolve];
}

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
  const [autoResolve, setAutoResolve] = useAutoResolve();
  const thinking = useBotThinking();
  const error = useBotError();
  const last = lastBotAction(useLoggedActions(viewer), bot);
  const text = botActionText(last, bot);
  return (
    <div className={styles.status} data-testid="bot-status" data-thinking={thinking}>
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
        ) : thinking ? (
          <p role="status" className={styles.thinking}>
            <span className={styles.dots} aria-hidden="true" />
            Bot is thinking…
          </p>
        ) : (
          <p role="status" className={styles.idle}>
            {text ? (
              <>
                <span className={styles.label}>Bot&apos;s last action</span> {text}
              </>
            ) : (
              "Bot is waiting."
            )}
          </p>
        )}
      </div>
      <label className={styles.speed}>
        <input
          type="checkbox"
          data-testid="auto-resolve-toggle"
          checked={autoResolve}
          onChange={(event) => setAutoResolve(event.target.checked)}
        />
        <span>Resolve triggers automatically</span>
      </label>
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
