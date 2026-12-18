/**
 * O modelo do painel do log (#121), puro e sem React: agrupa as ações por turno,
 * e parte uma linha em texto e referências às cartas que ela nomeia.
 */

import { formatEvents, mergePayments, mergeSeen, type LogEntry } from "@/lib/sim/client/log";
import type { MatchHistory } from "@/lib/sim/client/match-controller";
import type { CardDefinitionMap, CardInstanceId, GameState, Seat } from "@/lib/sim/engine";

export interface LoggedAction {
  /** O assento do intent. */
  readonly seat: Seat;
  readonly lines: readonly LogEntry[];
  /** Posição do intent no log da partida. */
  readonly index: number;
}

/** As linhas de uma ação que caem em um turno. */
export interface TurnChunk {
  readonly action: LoggedAction;
  /** O ator real das linhas (#615), não o assento do intent; null = evento sem ator ("Game"). */
  readonly seat: Seat | null;
  readonly lines: readonly LogEntry[];
}

export interface TurnSection {
  readonly turn: number;
  /** "Setup", "Turn 2 · You" ou "Turn 2". */
  readonly title: string;
  readonly chunks: readonly TurnChunk[];
}

/**
 * Agrupa as ações visíveis por turno. Uma ação que atravessa a virada ("End Turn")
 * aparece nos dois turnos, só com as linhas de cada um; o cabeçalho "Turn N · …"
 * é o título da seção, não uma linha.
 */
export interface GroupActionsOptions {
  /** Drop `minor` bookkeeping lines (phases, steps, Cleanups, decisions). */
  readonly hideMinor?: boolean;
}

export function groupActionsByTurn(
  actions: readonly LoggedAction[],
  options: GroupActionsOptions = {},
): TurnSection[] {
  const hideMinor = options.hideMinor ?? false;
  const sections: { turn: number; title: string | null; chunks: TurnChunk[] }[] = [];
  const sectionOf = (turn: number) => {
    let section = sections.at(-1);
    if (section === undefined || section.turn !== turn) {
      section = { turn, title: null, chunks: [] };
      sections.push(section);
    }
    return section;
  };
  for (const action of actions) {
    let chunk: { turn: number; seat: Seat | null; lines: LogEntry[] } | null = null;
    for (const line of action.lines) {
      if (hideMinor && line.minor) continue;
      const section = sectionOf(line.turn);
      if (line.kind === "turnStarted" && section.title === null) {
        section.title = line.text;
        chunk = null;
        continue;
      }
      if (chunk === null || chunk.turn !== line.turn || chunk.seat !== line.seat) {
        chunk = { turn: line.turn, seat: line.seat, lines: [] };
        section.chunks.push({ action, seat: line.seat, lines: chunk.lines });
      }
      const last = chunk.lines.at(-1);
      const merged = last === undefined ? null : mergePayments(last, line);
      if (merged === null) chunk.lines.push(line);
      else chunk.lines[chunk.lines.length - 1] = merged;
    }
  }
  return sections.map(({ turn, title, chunks }) => ({
    turn,
    title: title ?? (turn === 0 ? "Setup" : `Turn ${turn}`),
    chunks,
  }));
}

export type LinePart =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "card"; readonly text: string; readonly ref: CardInstanceId };

/** Parte a linha em trechos de texto e nomes de carta (na ordem em que aparecem). */
export function splitLine(line: LogEntry): LinePart[] {
  const found: { start: number; end: number; ref: CardInstanceId }[] = [];
  line.cardRefs.forEach((ref, i) => {
    const name = line.cardNames[i];
    if (!name) return;
    let from = 0;
    for (;;) {
      const start = line.text.indexOf(name, from);
      if (start < 0) return;
      const end = start + name.length;
      from = end;
      if (found.some((f) => start < f.end && end > f.start)) continue;
      found.push({ start, end, ref });
      return;
    }
  });
  found.sort((a, b) => a.start - b.start);
  const parts: LinePart[] = [];
  let cursor = 0;
  for (const f of found) {
    if (f.start > cursor) parts.push({ kind: "text", text: line.text.slice(cursor, f.start) });
    parts.push({ kind: "card", text: line.text.slice(f.start, f.end), ref: f.ref });
    cursor = f.end;
  }
  if (cursor < line.text.length) parts.push({ kind: "text", text: line.text.slice(cursor) });
  return parts;
}

/** The log as readable English text: turn headers, then one labelled line per entry. */
export function copyLogText(
  sections: readonly TurnSection[],
  labelOf: (seat: Seat | null) => string,
): string {
  return sections
    .map((section) => {
      const rows = [section.title];
      for (const chunk of section.chunks) {
        const label = labelOf(chunk.seat);
        for (const line of chunk.lines) rows.push(`${label}: ${line.text}`);
      }
      return rows.join("\n");
    })
    .join("\n\n");
}

/** How the log names a seat in the timeline and the copied text. */
export function logSeatLabel(viewer: Seat, bot: Seat | null, seat: Seat): string {
  if (bot !== null) {
    if (seat === bot) return "Bot";
    if (seat === viewer) return "You";
  }
  return seat === "p1" ? "Player 1" : "Player 2";
}

const INTENT_LABELS: Readonly<Record<string, string>> = {
  endTurn: "Ended the turn",
  concede: "Conceded",
  passPriority: "Passed Priority",
  passFocus: "Passed Focus",
  decide: "Answered a decision",
  playCard: "Played a card",
  activateAbility: "Used an ability",
  activateRune: "Activated a Rune",
  standardMove: "Moved units",
  hide: "Hid a card",
  mulligan: "Mulliganed",
  startGame: "Started the game",
};

export interface TimelineContext {
  /** The viewer's projection now, for public card names. */
  readonly view: GameState;
  readonly defs: CardDefinitionMap;
  readonly viewer: Seat;
  readonly bot: Seat | null;
}

export interface TimelineStep {
  readonly index: number;
  readonly turn: number;
  readonly seat: Seat;
  /** "Turn 2 · You" or "Setup · You". */
  readonly title: string;
  readonly summary: string;
  /** The other key lines of the step, e.g. the bot's grouped reply. */
  readonly detail: string;
  readonly applied: boolean;
  readonly current: boolean;
}

/** Labels for the timeline: each undo step as a turn, a seat and a short action. */
export function historyTimeline(history: MatchHistory, context: TimelineContext): TimelineStep[] {
  // #773: "Turn N" is the Turn Player's own count, as in the panel and the log headers.
  const startedBy: Record<Seat, number> = { p1: 0, p2: 0 };
  let turnPlayer: Seat | null = null;
  return history.steps.map((step) => {
    const turnNumber = turnPlayer === null ? step.turn : startedBy[turnPlayer];
    for (const entry of step.entries) {
      for (const event of entry.events) {
        if (event.kind !== "turnStarted") continue;
        startedBy[event.turnPlayer] += 1;
        turnPlayer = event.turnPlayer;
      }
    }
    const intent = step.entries[0]!.intent;
    const events = step.entries.flatMap((entry) => entry.events);
    const started = events.filter((event) => event.kind === "turnStarted").length;
    const view: GameState = {
      ...context.view,
      turn: { ...context.view.turn, number: step.turn + started },
    };
    const lines = formatEvents(events, {
      view,
      defs: context.defs,
      viewer: context.viewer,
      seen: mergeSeen(step.entries, context.viewer),
      opponentName: context.bot === null ? "Opponent" : "Bot",
    });
    const keyLines = lines.filter((line) => !line.minor && line.kind !== "turnStarted");
    const primary =
      intent.type === "endTurn"
        ? undefined
        : (keyLines.find((line) => line.seat === step.seat) ?? keyLines[0]);
    const seat = logSeatLabel(context.viewer, context.bot, step.seat);
    const summary = primary?.text ?? INTENT_LABELS[intent.type] ?? "Took an action";
    const detail = keyLines
      .filter((line) => line !== primary)
      .slice(0, 2)
      .map((line) => line.text)
      .join(" · ");
    return {
      index: step.index,
      turn: step.turn,
      seat: step.seat,
      title: step.turn === 0 ? `Setup · ${seat}` : `Turn ${turnNumber} · ${seat}`,
      summary,
      detail,
      applied: step.applied,
      current: step.current,
    };
  });
}
