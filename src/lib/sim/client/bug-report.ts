/**
 * Snapshot automático do momento do jogo para o bug report (issue #1210):
 * turno, fase, jogador ativo, placar, seed/room/match id, decks e o log
 * legível recente. Puro e sem React; recebe só a view projetada do assento,
 * o log já redigido e as defs que o assento conhece — no online nunca lê o
 * estado completo nem informação oculta do oponente.
 */
import {
  BUG_REPORT_LOG_MAX_CHARS,
  bugReportContextSchema,
  type BugReportContext,
  type FeedbackDeckSummary,
} from "@/lib/feedback";
import type { CardDefinitionMap, GameState, Seat, TurnPhase } from "@/lib/sim/engine";
import { formatEvents, mergeSeen } from "./log";
import type { LogEntry } from "./match-controller";
import { playerTurnNumber } from "./turn-number";

const MAX_LOG_LINES = 160;

const PHASE_LABELS: Readonly<Record<TurnPhase, string>> = {
  battlefield: "Battlefield",
  turnOrder: "Turn order",
  mulligan: "Mulligan",
  ready: "Ready",
  awaken: "Awaken",
  beginning: "Beginning",
  channel: "Channel",
  draw: "Draw",
  main: "Main",
  ending: "Ending",
};

export function phaseLabel(phase: TurnPhase): string {
  return PHASE_LABELS[phase] ?? phase;
}

export interface MatchLogSnapshot {
  readonly text: string;
  readonly truncated: boolean;
}

function capLog(rows: readonly string[]): MatchLogSnapshot {
  let selected = rows;
  let truncated = false;
  if (selected.length > MAX_LOG_LINES) {
    selected = selected.slice(-MAX_LOG_LINES);
    truncated = true;
  }
  let text = selected.join("\n");
  if (text.length > BUG_REPORT_LOG_MAX_CHARS) {
    text = text.slice(text.length - BUG_REPORT_LOG_MAX_CHARS);
    const newline = text.indexOf("\n");
    if (newline >= 0 && newline < text.length - 1) text = text.slice(newline + 1);
    truncated = true;
  }
  return { text, truncated };
}

/** The recent readable log lines for one seat, from its projected view and redacted log. */
export function formatMatchLogForReport(input: {
  readonly view: GameState;
  readonly defs: CardDefinitionMap;
  readonly log: readonly LogEntry[];
  readonly seat: Seat;
  readonly opponentName?: "Opponent" | "Bot";
}): MatchLogSnapshot {
  const { view, defs, log, seat } = input;
  const opponentName = input.opponentName ?? "Opponent";
  const events = log.flatMap((entry) => entry.events);
  if (events.length === 0) return { text: "", truncated: false };
  const lines = formatEvents(events, {
    view,
    defs,
    viewer: seat,
    seen: mergeSeen(log, seat),
    opponentName,
  });
  const rows: string[] = [];
  for (const line of lines) {
    if (line.kind === "turnStarted") {
      rows.push(line.text);
      continue;
    }
    const actor = line.seat === null ? "Game" : line.seat === seat ? "You" : opponentName;
    rows.push(`${actor}: ${line.text}`);
  }
  return capLog(rows);
}

function cleanDeck(deck: FeedbackDeckSummary | undefined): FeedbackDeckSummary | undefined {
  if (deck === undefined) return undefined;
  const out: { name: string; legend?: string; champion?: string } = { name: deck.name };
  if (deck.legend !== undefined && deck.legend !== "") out.legend = deck.legend;
  if (deck.champion !== undefined && deck.champion !== "") out.champion = deck.champion;
  return out;
}

export interface BugReportSnapshotInput {
  readonly screen: "practice" | "online";
  readonly view: GameState;
  readonly log: readonly LogEntry[];
  readonly defs: CardDefinitionMap;
  readonly seat: Seat;
  readonly opponentName?: "Opponent" | "Bot";
  readonly seed?: number;
  readonly roomCode?: string;
  readonly matchId?: string | null;
  readonly mode?: string;
  readonly decks?: {
    readonly you?: FeedbackDeckSummary;
    readonly opponent?: FeedbackDeckSummary;
  };
  /** Injectable clock for tests; defaults to the browser's current time. */
  readonly capturedAt?: string;
}

/** Builds the validated snapshot attached to a feedback/bug report. */
export function buildBugReportContext(input: BugReportSnapshotInput): BugReportContext {
  const { view, seat } = input;
  const opponent: Seat = seat === "p1" ? "p2" : "p1";
  const log = formatMatchLogForReport({
    view,
    defs: input.defs,
    log: input.log,
    seat,
    opponentName: input.opponentName ?? "Opponent",
  });
  const you = cleanDeck(input.decks?.you);
  const them = cleanDeck(input.decks?.opponent);
  const decks =
    you !== undefined || them !== undefined
      ? { ...(you ? { you } : {}), ...(them ? { opponent: them } : {}) }
      : undefined;
  const context: BugReportContext = {
    version: 1,
    screen: input.screen,
    capturedAt: input.capturedAt ?? new Date().toISOString(),
    turn: playerTurnNumber(view.turn),
    phase: phaseLabel(view.turn.phase),
    activePlayer: view.turn.turnPlayer === seat ? "you" : "opponent",
    status: view.status.kind,
    score: {
      you: view.players[seat].points,
      opponent: view.players[opponent].points,
      victoryScore: view.victoryScore,
    },
    ...(input.seed !== undefined ? { seed: input.seed } : {}),
    ...(input.roomCode !== undefined && input.roomCode !== "" ? { roomCode: input.roomCode } : {}),
    ...(input.matchId !== undefined && input.matchId !== null && input.matchId !== ""
      ? { matchId: input.matchId }
      : {}),
    ...(input.mode !== undefined && input.mode !== "" ? { mode: input.mode } : {}),
    ...(decks !== undefined ? { decks } : {}),
    log: log.text,
    ...(log.truncated ? { logTruncated: true } : {}),
  };
  return bugReportContextSchema.parse(context);
}
