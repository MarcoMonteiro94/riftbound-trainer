"use client";

/**
 * O log de turno (#132; o painel completo é o #121): cada evento do engine em
 * uma linha em inglês (`formatEvents`), agrupado pelo intent que o causou. Cada
 * grupo leva o rótulo do assento que agiu ("Bot", "You", "Player 2") e a última
 * ação do bot fica destacada (`data-last-bot-action`).
 */

import { useEffect, useMemo, useRef } from "react";
import type { Seat } from "@/lib/sim/engine";
import { formatEvents, type LogEntry as LogLine } from "@/lib/sim/client/log";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import { useLog, useView } from "@/lib/sim/client/react";
import styles from "./turn-log.module.css";

export interface LoggedAction {
  /** O assento do intent. */
  readonly seat: Seat;
  readonly lines: readonly LogLine[];
  /** Posição do intent no log da partida. */
  readonly index: number;
}

/** Agrupa as linhas formatadas pelo intent que gerou os eventos (uma linha por evento). */
export function useLoggedActions(viewer: Seat): readonly LoggedAction[] {
  const log = useLog();
  const view = useView(viewer);
  return useMemo(() => {
    const lines = formatEvents(
      log.flatMap((entry) => entry.events),
      { view, defs: DECK_DEFS, viewer },
    );
    const actions: LoggedAction[] = [];
    let cursor = 0;
    log.forEach((entry, index) => {
      const slice = lines.slice(cursor, cursor + entry.events.length);
      cursor += entry.events.length;
      actions.push({ seat: entry.intent.seat, lines: slice, index });
    });
    return actions;
  }, [log, view, viewer]);
}

/** The last action by `bot` that shows in the log, or null. */
export function lastBotAction(
  actions: readonly LoggedAction[],
  bot: Seat | null,
): LoggedAction | null {
  if (bot === null) return null;
  return actions.findLast((a) => a.seat === bot && a.lines.some((l) => !l.minor)) ?? null;
}

export function TurnLog({
  viewer,
  bot,
}: {
  readonly viewer: Seat;
  /** The seat the bot plays, or null in hot-seat. */
  readonly bot: Seat | null;
}) {
  const actions = useLoggedActions(viewer);
  const lastBot = lastBotAction(actions, bot);
  const scroller = useRef<HTMLOListElement>(null);
  const shown = actions.filter((a) => a.lines.some((l) => !l.minor));
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [shown.length]);

  const labelOf = (seat: Seat) =>
    bot !== null ? (seat === bot ? "Bot" : "You") : seat === "p1" ? "Player 1" : "Player 2";

  if (shown.length === 0) return <p className={styles.empty}>No events yet.</p>;
  return (
    <ol className={styles.log} aria-label="Turn log entries" ref={scroller} data-testid="turn-log">
      {shown.map((action) => (
        <li
          key={action.index}
          className={styles.action}
          data-seat={action.seat}
          data-last-bot-action={action === lastBot ? "true" : undefined}
        >
          <span className={styles.who}>{labelOf(action.seat)}</span>
          <span className={styles.lines}>
            {action.lines
              .filter((l) => !l.minor)
              .map((line, i) => (
                <span key={i} className={styles.line} data-kind={line.kind}>
                  {line.text}
                </span>
              ))}
          </span>
        </li>
      ))}
    </ol>
  );
}
