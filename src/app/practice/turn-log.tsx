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
import type { SeatNames } from "@/lib/sim/client/seat-names";
import { formatEvents, mergeSeen, type LogEntry, type LogKind } from "@/lib/sim/client/log";
import { useLog, useMatchController, useView } from "@/lib/sim/client/react";
import {
  copyLogText,
  groupActionsByTurn,
  logSeatLabel,
  splitLine,
  type LoggedAction,
  type TurnChunk,
} from "./turn-log-model";
import { ViewCardButton } from "@/components/cards";
import { catalogPreview } from "@/components/cards/catalog-preview";
import styles from "./turn-log.module.css";

export type { LoggedAction } from "./turn-log-model";

/** Agrupa as linhas formatadas pelo intent que gerou os eventos (uma linha por evento). */
export function useLoggedActions(
  viewer: Seat,
  bot: Seat | null = null,
  spectator = false,
  seatNames?: SeatNames,
): readonly LoggedAction[] {
  const { defs } = useMatchController();
  const log = useLog();
  const view = useView(viewer);
  return useMemo(() => {
    const lines = formatEvents(
      log.flatMap((entry) => entry.events),
      {
        view,
        defs,
        viewer,
        seen: mergeSeen(log, viewer),
        opponentName: bot === null ? "Opponent" : "Bot",
        ...(spectator ? { spectator: true } : {}),
        ...(seatNames === undefined ? {} : { playerNames: seatNames }),
      },
    );
    const actions: LoggedAction[] = [];
    let cursor = 0;
    log.forEach((entry, index) => {
      const slice = lines.slice(cursor, cursor + entry.events.length);
      cursor += entry.events.length;
      actions.push({ seat: entry.intent.seat, lines: slice, index });
    });
    return actions;
  }, [bot, defs, log, seatNames, spectator, view, viewer]);
}

/** The last action by `bot` that shows something of the bot's own, or null. */
export function lastBotAction(
  actions: readonly LoggedAction[],
  bot: Seat | null,
): LoggedAction | null {
  if (bot === null) return null;
  return actions.findLast((a) => a.seat === bot && botActionText(a, bot) !== undefined) ?? null;
}

/**
 * What the bot itself did in `action`. The turn change it caused is not its action, and
 * neither is what its Pass resolved for the player (#774): only lines whose actor is the bot.
 * With `turn`, only what it did in that turn.
 */
export function botActionText(
  action: LoggedAction | null,
  bot: Seat,
  turn?: number,
): string | undefined {
  if (!action) return undefined;
  const own = (line: LogEntry) =>
    !line.minor &&
    line.kind !== "turnStarted" &&
    line.seat === bot &&
    (turn === undefined || line.turn === turn);
  const text = action.lines.findLast(own)?.text;
  if (text !== undefined || turn !== undefined) return text;
  if (action.lines.some((line) => line.kind === "turnStarted" && line.seat !== bot)) {
    return "Ended the turn";
  }
  return undefined;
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
  spectator = false,
  seatNames,
  onHighlight,
}: {
  readonly viewer: Seat;
  /** The seat the bot plays, or null in hot-seat. */
  readonly bot: Seat | null;
  /** Neutral spectator log (seat names, no "You"). */
  readonly spectator?: boolean;
  /** The players' names, for the spectator (#1366). */
  readonly seatNames?: SeatNames;
  /** The card to highlight on the table, or null. */
  readonly onHighlight?: (card: LogCardRef | null) => void;
}) {
  const actions = useLoggedActions(viewer, bot, spectator, seatNames);
  const lastBot = lastBotAction(actions, bot);
  const [keyEvents, setKeyEvents] = useState(true);
  const sections = useMemo(
    () => groupActionsByTurn(actions, { hideMinor: keyEvents }),
    [actions, keyEvents],
  );
  const empty = sections.length === 0;
  const lastKey = sections.length > 0 ? `${sections.at(-1)!.turn}:${sections.at(-1)!.title}` : null;
  // A new turn collapses the earlier ones again; the current turn is open by default.
  const [collapsed, setCollapsed] = useState<{ key: string | null; showEarlier: boolean }>({
    key: null,
    showEarlier: false,
  });
  const showEarlier = collapsed.key === lastKey && collapsed.showEarlier;
  if (collapsed.key !== lastKey) setCollapsed({ key: lastKey, showEarlier: false });
  const visibleSections = showEarlier ? sections : sections.slice(-1);
  const lastChunk = (() => {
    for (let i = visibleSections.length - 1; i >= 0; i--) {
      const chunk = visibleSections[i]!.chunks.at(-1);
      if (chunk) return chunk;
    }
    return null;
  })();
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const observedHeight = useRef<number | null>(null);
  const previousActions = useRef<number | null>(null);
  const [behind, setBehind] = useState(false);
  const [hover, setHover] = useState<LogCardRef | null>(null);
  const [pinned, setPinned] = useState<LogCardRef | null>(null);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
  const active = hover ?? pinned;

  const labelOf = (seat: Seat | null) =>
    seat === null ? "Game" : (seatNames?.[seat] ?? logSeatLabel(viewer, bot, seat));

  useEffect(() => {
    onHighlight?.(active);
  }, [active, onHighlight]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const count = actions.length;
    const previous = previousActions.current;
    previousActions.current = count;
    if (previous !== null && count === previous) return;
    if (stick.current) el.scrollTop = el.scrollHeight;
    else if (previous !== null && count > previous) setBehind(true);
  }, [actions.length]);

  // The phone sheet is hidden while closed (no layout, nothing to scroll): when it opens
  // and the player had not scrolled up, it opens on the newest line.
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      observedHeight.current = el.clientHeight;
      if (stick.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [empty]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const atEnd = el.scrollHeight - el.scrollTop - el.clientHeight <= STICK_SLACK;
    // #1445: a box resized since the observer last saw it is not the player scrolling up.
    const seen = observedHeight.current;
    if (!atEnd && seen !== null && el.clientHeight !== seen) return;
    stick.current = atEnd;
    if (atEnd) setBehind(false);
  };
  const jumpToLatest = () => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
    stick.current = true;
    setBehind(false);
  };
  const copyLog = async () => {
    try {
      await navigator.clipboard.writeText(copyLogText(sections, labelOf));
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }
  };

  if (empty) return <p className={styles.empty}>No events yet.</p>;
  return (
    <div className={styles.wrap}>
      <div className={styles.tools} role="toolbar" aria-label="Turn log controls">
        {sections.length > 1 ? (
          <button
            type="button"
            className={styles.tool}
            aria-expanded={showEarlier}
            onClick={() => setCollapsed({ key: lastKey, showEarlier: !showEarlier })}
          >
            {showEarlier ? "Hide earlier turns" : "Show earlier turns"}
          </button>
        ) : null}
        <button
          type="button"
          className={styles.tool}
          aria-pressed={keyEvents}
          onClick={() => setKeyEvents((value) => !value)}
        >
          Key events
        </button>
        <button type="button" className={styles.tool} onClick={() => void copyLog()}>
          Copy log
        </button>
        <span
          className={copyStatus === "failed" ? styles.copyFailed : styles.copyStatus}
          aria-live="polite"
        >
          {copyStatus === "copied" ? "Copied." : copyStatus === "failed" ? "Couldn't copy." : ""}
        </span>
      </div>
      <div
        className={styles.scroller}
        ref={scroller}
        onScroll={onScroll}
        data-testid="turn-log"
        data-scrollable=""
      >
        {visibleSections.map((section) => (
          <section
            key={`${section.turn}-${section.chunks[0]?.action.index ?? section.title}`}
            className={styles.turn}
            aria-label={section.title}
          >
            <h3 className={styles.turnTitle}>{section.title}</h3>
            <ol className={styles.log} aria-label={`${section.title} entries`}>
              {section.chunks.map((chunk) => (
                <ActionItem
                  key={`${chunk.action.index}-${chunk.lines[0]?.turn}-${chunk.seat ?? "game"}-${section.chunks.indexOf(chunk)}`}
                  chunk={chunk}
                  labelOf={labelOf}
                  named={seatNames !== undefined}
                  last={chunk.action === lastBot && isLastChunk(sections, chunk)}
                  current={chunk === lastChunk}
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
  named,
  last,
  current,
  active,
  pinned,
  onHover,
  onPin,
}: {
  chunk: TurnChunk;
  labelOf: (seat: Seat | null) => string;
  /** The label is a player's name, on its own line (#1366). */
  named: boolean;
  last: boolean;
  current: boolean;
  active: LogCardRef | null;
  pinned: LogCardRef | null;
  onHover: (card: LogCardRef | null) => void;
  onPin: (card: LogCardRef) => void;
}) {
  return (
    <li
      className={styles.action}
      data-seat={chunk.seat ?? "game"}
      data-named={named ? "true" : undefined}
      data-last-bot-action={last ? "true" : undefined}
      aria-current={current ? "step" : undefined}
    >
      <span className={styles.who} title={labelOf(chunk.seat)}>
        {labelOf(chunk.seat)}
      </span>
      <span className={styles.lines}>
        {chunk.lines.map((line, i) => (
          <span key={i} className={styles.line} data-kind={line.kind}>
            <LineIcon icon={lineIcon(line.kind)} />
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
        const isPinned = pinned?.ref === part.ref;
        return (
          <Fragment key={i}>
            <button
              type="button"
              className={styles.cardName}
              aria-pressed={isPinned}
              data-active={active?.ref === part.ref ? "true" : undefined}
              onPointerEnter={(e) => e.pointerType === "mouse" && onHover(card)}
              onPointerLeave={(e) => e.pointerType === "mouse" && onHover(null)}
              onFocus={(e) => e.currentTarget.matches(":focus-visible") && onHover(card)}
              onBlur={() => onHover(null)}
              onClick={() => onPin(card)}
            >
              {part.text}
            </button>
            {/* #725: the pinned name offers View, so the card opens large from the log. */}
            {isPinned ? (
              <ViewCardButton card={catalogPreview(part.text)} className={styles.logView} />
            ) : null}
          </Fragment>
        );
      })}
    </>
  );
}

export type LineIconName = "play" | "draw" | "combat" | "score" | "rune" | "move" | "turn" | "dot";

const ICON_KINDS: Readonly<Record<Exclude<LineIconName, "dot">, readonly string[]>> = {
  play: [
    "cardPlayed",
    "playedCardEntered",
    "abilityActivated",
    "attached",
    "targeted",
    "countered",
    "chainItemRemoved",
  ],
  draw: [
    "cardsDrawn",
    "drew",
    "mulligan",
    "looked",
    "revealed",
    "predicted",
    "returnedToHand",
    "recycled",
  ],
  combat: [
    "damageDealt",
    "damagePrevented",
    "unitKilled",
    "stunned",
    "unitDesignated",
    "banished",
    "discarded",
    "burned",
    "leftBoard",
    "tokenCeasedToExist",
  ],
  score: [
    "pointsGained",
    "pointsLost",
    "scored",
    "finalPointDenied",
    "controlEstablished",
    "battlefieldControlLost",
    "gameEnded",
    "burnOut",
  ],
  rune: ["runeActivated", "runesChanneled", "exhausted", "readied"],
  move: ["unitMoved", "recalled", "controllerChanged", "cardHidden", "hiddenRemoved"],
  turn: [
    "turnStarted",
    "phaseStarted",
    "stepStarted",
    "cleanup",
    "focusPassed",
    "decisionRequested",
    "decided",
  ],
};

/** The small glyph in front of a log line (#503): what kind of thing happened. */
export function lineIcon(kind: LogKind): LineIconName {
  if (kind.startsWith("combat") || kind.startsWith("showdown")) return "combat";
  for (const [icon, kinds] of Object.entries(ICON_KINDS)) {
    if (kinds.includes(kind)) return icon as LineIconName;
  }
  return "dot";
}

const ICON_PATHS: Readonly<Record<LineIconName, string>> = {
  play: "M4 2h6v10H4z M7 5v4",
  draw: "M3 3h5v8H3z M10 5v6 M8 11h2",
  combat: "M3 13 13 3 M10 3h3v3 M3 10l3 3",
  score: "M8 2l1.8 3.8 4.2.5-3.1 2.9.8 4.1L8 11.3 4.3 13.3l.8-4.1L2 6.3l4.2-.5z",
  rune: "M8 2l5 6-5 6-5-6z",
  move: "M2 8h11 M9 4l4 4-4 4",
  turn: "M4 14V2 M4 3h8l-2 3 2 3H4",
  dot: "M8 8h.01",
};

function LineIcon({ icon }: { readonly icon: LineIconName }) {
  return (
    <svg
      className={styles.icon}
      data-icon={icon}
      aria-hidden="true"
      viewBox="0 0 16 16"
      width="12"
      height="12"
    >
      <path
        d={ICON_PATHS[icon]}
        fill="none"
        stroke="currentColor"
        strokeWidth={icon === "dot" ? 4 : 1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
