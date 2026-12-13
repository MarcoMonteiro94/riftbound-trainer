"use client";

/**
 * O log de turno (#132, #121): cada evento do engine em uma linha em inglês
 * (`formatEvents`), agrupado por turno e, dentro do turno, pelo intent que o
 * causou. Cada ação leva o rótulo do assento que agiu ("Bot", "You", "Player 2")
 * e a última ação do bot fica destacada (`data-last-bot-action`). O painel rola
 * sozinho para a linha mais nova, a menos que o jogador tenha rolado para cima.
 * O nome de uma carta é um botão: passar o mouse ou tocar nele destaca a carta
 * na mesa (`onHighlight`, que alimenta o `HighlightContext`).
 */

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { CardInstanceId, Seat } from "@/lib/sim/engine";
import { formatEvents, type LogEntry } from "@/lib/sim/client/log";
import { useLog, useMatchController, useView } from "@/lib/sim/client/react";
import { groupActionsByTurn, splitLine, type LoggedAction, type TurnChunk } from "./turn-log-model";
import styles from "./turn-log.module.css";

export type { LoggedAction } from "./turn-log-model";

/** Agrupa as linhas formatadas pelo intent que gerou os eventos (uma linha por evento). */
export function useLoggedActions(viewer: Seat): readonly LoggedAction[] {
  const { defs } = useMatchController();
  const log = useLog();
  const view = useView(viewer);
  return useMemo(() => {
    const lines = formatEvents(
      log.flatMap((entry) => entry.events),
      { view, defs, viewer },
    );
    const actions: LoggedAction[] = [];
    let cursor = 0;
    log.forEach((entry, index) => {
      const slice = lines.slice(cursor, cursor + entry.events.length);
      cursor += entry.events.length;
      actions.push({ seat: entry.intent.seat, lines: slice, index });
    });
    return actions;
  }, [defs, log, view, viewer]);
}

/** The last action by `bot` that shows in the log, or null. */
export function lastBotAction(
  actions: readonly LoggedAction[],
  bot: Seat | null,
): LoggedAction | null {
  if (bot === null) return null;
  return actions.findLast((a) => a.seat === bot && a.lines.some((l) => !l.minor)) ?? null;
}

/** What the bot itself did in `action`; the turn change it caused is not its action. */
export function botActionText(action: LoggedAction | null, bot: Seat): string | undefined {
  if (!action) return undefined;
  if (action.lines.some((line) => line.kind === "turnStarted" && line.seat !== bot)) {
    return "Ended the turn";
  }
  return action.lines.findLast(
    (line) =>
      !line.minor && line.kind !== "turnStarted" && (line.seat === bot || line.seat === null),
  )?.text;
}

/** A card the player is pointing at in the log. */
export interface LogCardRef {
  readonly ref: CardInstanceId;
  readonly name: string;
}

/** How close to the end counts as "at the end" (px). */
const STICK_SLACK = 24;

export function TurnLog({
  viewer,
  bot,
  onHighlight,
}: {
  readonly viewer: Seat;
  /** The seat the bot plays, or null in hot-seat. */
  readonly bot: Seat | null;
  /** The card to highlight on the table, or null. */
  readonly onHighlight?: (card: LogCardRef | null) => void;
}) {
  const actions = useLoggedActions(viewer);
  const lastBot = lastBotAction(actions, bot);
  const sections = useMemo(() => groupActionsByTurn(actions), [actions]);
  const empty = sections.length === 0;
  const lineCount = sections.reduce(
    (total, section) =>
      total + 1 + section.chunks.reduce((count, chunk) => count + chunk.lines.length, 0),
    0,
  );
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [behind, setBehind] = useState(false);
  const [hover, setHover] = useState<LogCardRef | null>(null);
  const [pinned, setPinned] = useState<LogCardRef | null>(null);
  const active = hover ?? pinned;

  useEffect(() => {
    onHighlight?.(active);
  }, [active, onHighlight]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (stick.current) el.scrollTop = el.scrollHeight;
    else setBehind(true);
  }, [lineCount]);

  // The phone sheet is hidden while closed (no layout, nothing to scroll): when it opens
  // and the player had not scrolled up, it opens on the newest line.
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [empty]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const atEnd = el.scrollHeight - el.scrollTop - el.clientHeight <= STICK_SLACK;
    stick.current = atEnd;
    if (atEnd) setBehind(false);
  };
  const jumpToLatest = () => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
    stick.current = true;
    setBehind(false);
  };

  const labelOf = (seat: Seat) =>
    bot !== null ? (seat === bot ? "Bot" : "You") : seat === "p1" ? "Player 1" : "Player 2";

  if (empty) return <p className={styles.empty}>No events yet.</p>;
  return (
    <div className={styles.wrap}>
      <div className={styles.scroller} ref={scroller} onScroll={onScroll} data-testid="turn-log">
        {sections.map((section) => (
          <section
            key={`${section.turn}-${section.chunks[0]?.action.index ?? section.title}`}
            className={styles.turn}
            aria-label={section.title}
          >
            <h3 className={styles.turnTitle}>{section.title}</h3>
            <ol className={styles.log} aria-label={`${section.title} entries`}>
              {section.chunks.map((chunk) => (
                <ActionItem
                  key={`${chunk.action.index}-${chunk.lines[0]?.turn}`}
                  chunk={chunk}
                  labelOf={labelOf}
                  last={chunk.action === lastBot && isLastChunk(sections, chunk)}
                  active={active}
                  onHover={setHover}
                  onPin={(card) => setPinned((prev) => (prev?.ref === card.ref ? null : card))}
                  pinned={pinned}
                />
              ))}
            </ol>
          </section>
        ))}
      </div>
      {behind ? (
        <button type="button" className={styles.latest} onClick={jumpToLatest}>
          Jump to latest
        </button>
      ) : null}
    </div>
  );
}

/** An action that crosses a turn change has one chunk per turn; only the last one is "the last action". */
function isLastChunk(sections: ReturnType<typeof groupActionsByTurn>, chunk: TurnChunk): boolean {
  for (let i = sections.length - 1; i >= 0; i--) {
    const found = sections[i]!.chunks.findLast((c) => c.action === chunk.action);
    if (found) return found === chunk;
  }
  return false;
}

function ActionItem({
  chunk,
  labelOf,
  last,
  active,
  pinned,
  onHover,
  onPin,
}: {
  chunk: TurnChunk;
  labelOf: (seat: Seat) => string;
  last: boolean;
  active: LogCardRef | null;
  pinned: LogCardRef | null;
  onHover: (card: LogCardRef | null) => void;
  onPin: (card: LogCardRef) => void;
}) {
  return (
    <li
      className={styles.action}
      data-seat={chunk.action.seat}
      data-last-bot-action={last ? "true" : undefined}
    >
      <span className={styles.who}>{labelOf(chunk.lines[0]?.seat ?? chunk.action.seat)}</span>
      <span className={styles.lines}>
        {chunk.lines.map((line, i) => (
          <span key={i} className={styles.line} data-kind={line.kind}>
            <span>
              <LineText
                line={line}
                active={active}
                pinned={pinned}
                onHover={onHover}
                onPin={onPin}
              />
            </span>
          </span>
        ))}
      </span>
    </li>
  );
}

function LineText({
  line,
  active,
  pinned,
  onHover,
  onPin,
}: {
  line: LogEntry;
  active: LogCardRef | null;
  pinned: LogCardRef | null;
  onHover: (card: LogCardRef | null) => void;
  onPin: (card: LogCardRef) => void;
}) {
  return (
    <>
      {splitLine(line).map((part, i) => {
        if (part.kind === "text") return <Fragment key={i}>{part.text}</Fragment>;
        const card = { ref: part.ref, name: part.text };
        return (
          <button
            key={i}
            type="button"
            className={styles.cardName}
            aria-pressed={pinned?.ref === part.ref}
            data-active={active?.ref === part.ref ? "true" : undefined}
            onPointerEnter={(e) => e.pointerType === "mouse" && onHover(card)}
            onPointerLeave={(e) => e.pointerType === "mouse" && onHover(null)}
            onFocus={(e) => e.currentTarget.matches(":focus-visible") && onHover(card)}
            onBlur={() => onHover(null)}
            onClick={() => onPin(card)}
          >
            {part.text}
          </button>
        );
      })}
    </>
  );
}
