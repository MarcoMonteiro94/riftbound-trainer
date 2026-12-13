"use client";

/**
 * O estado do bot na mesa (#132): "Bot is thinking…" enquanto ele escolhe e a
 * sua última ação em destaque (a mesma linha do log). Também mostra uma falha
 * do bot em vez de deixar a partida parada sem explicação.
 */

import type { Seat } from "@/lib/sim/engine";
import { useBotError, useBotThinking } from "@/lib/sim/client/react";
import { lastBotAction, useLoggedActions } from "./turn-log";
import styles from "./bot-status.module.css";

export function BotStatus({ viewer, bot }: { readonly viewer: Seat; readonly bot: Seat }) {
  const thinking = useBotThinking();
  const error = useBotError();
  const last = lastBotAction(useLoggedActions(viewer), bot);
  // What the bot itself did; the turn change it caused (the human's draw) is not its action.
  const shown = last?.lines.filter((l) => !l.minor) ?? [];
  const own = shown.filter((l) => l.kind !== "turnStarted" && l.seat === bot);
  const text = (own.length > 0 ? own : shown).at(-1)?.text;
  return (
    <div className={styles.status} data-testid="bot-status" data-thinking={thinking}>
      {error ? (
        <p role="alert" className={styles.error}>
          The bot couldn&apos;t play: {error.message}
        </p>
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
  );
}
