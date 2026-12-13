/**
 * The match controller: the single door from the UI (and the bot, and the
 * practice modes) into the engine. Pure TypeScript, no React.
 *
 * A match is its config plus its intent log (see `replay`), so undo and redo
 * truncate and re-apply the log. The controller keeps the current state as a
 * cache, so a dispatch costs one `applyIntent`; undo replays the kept prefix
 * from the baseline (the state after `initialIntents`).
 *
 * A concession is final (650, 651.1): once a seat has conceded, `undo` and
 * `canUndo` refuse, even though no bot has played since. Conceding ends the
 * match at once, so the bot never gets a turn to answer it; letting the
 * player take it back would turn concede into a free "restart from here", and
 * an online match (F7) cannot undo it either. The UI asks for confirmation
 * before sending it instead. A loss on points can still be undone: replaying
 * a lost position is a training tool, giving up is not a move.
 */

import {
  applyIntent,
  checkIntent,
  createGame,
  DEFAULT_RULES,
  isIllegalIntentError,
  legalIntents,
  projectState,
  type CardDefinitionMap,
  type EngineRules,
  type GameConfigInput,
  type GameEvent,
  type GameState,
  type IllegalIntentCode,
  type Intent,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";

export interface MatchControllerOptions {
  readonly config: GameConfigInput;
  readonly defs: CardDefinitionMap;
  /** Defaults to `DEFAULT_RULES`. */
  readonly rules?: EngineRules;
  /** The human seat: undo walks back to before its intents. */
  readonly viewer: Seat;
  /**
   * Intents applied at creation (a scenario prefix). They are in the log but
   * form the baseline: undo never goes past them.
   */
  readonly initialIntents?: readonly IntentInput[];
}

/** One applied intent, in the canonical form the schema parsed, with its events. */
export interface LogEntry {
  readonly intent: Intent;
  readonly events: readonly GameEvent[];
}

/** A rejected intent is a value, not an exception. */
export type DispatchResult =
  | { readonly ok: true; readonly error?: undefined }
  | {
      readonly ok: false;
      readonly error: { readonly code: IllegalIntentCode; readonly message: string };
    };

export type MatchListener = () => void;

export interface MatchController {
  readonly viewer: Seat;
  /** The card definitions and rules the match runs with, for UI previews (cost, payment). */
  readonly defs: CardDefinitionMap;
  readonly rules: EngineRules;
  /** The full state, hidden cards included: for the local host only. */
  getState(): GameState;
  /** `projectState` of the current state for `seat`, cached until the state changes. */
  getView(seat: Seat): GameState;
  legalIntents(seat: Seat): IntentInput[];
  /** Dry run of `dispatch`: would the engine accept the intent now? Changes nothing. */
  check(intent: IntentInput): DispatchResult;
  /** Apply an intent from any seat. A new intent drops the redo branch. */
  dispatch(intent: IntentInput): DispatchResult;
  /** The applied intents and their events, oldest first. */
  getLog(): readonly LogEntry[];
  /** Every event of the log, flattened in order. */
  getEvents(): readonly GameEvent[];
  /** Back to the state before the viewer's last intent (and whatever followed it). */
  undo(): boolean;
  /** Re-apply the last undone step. */
  redo(): boolean;
  canUndo(): boolean;
  canRedo(): boolean;
  /** Increases on every change: a snapshot key for `useSyncExternalStore`. */
  getVersion(): number;
  /** Called after every change; returns the unsubscribe. */
  subscribe(listener: MatchListener): () => void;
}

export function createMatchController(options: MatchControllerOptions): MatchController {
  const { config, defs, viewer } = options;
  const rules = options.rules ?? DEFAULT_RULES;

  const apply = (from: GameState, intents: readonly IntentInput[]) => {
    let state = from;
    const entries: LogEntry[] = [];
    for (const input of intents) {
      const result = applyIntent(state, input, defs, rules);
      state = result.state;
      entries.push({ intent: result.intent, events: result.events });
    }
    return { state, entries };
  };

  // The baseline throws like `replay` on a bad config or prefix: a caller bug.
  const baseline = apply(createGame(config, defs, rules), options.initialIntents ?? []);
  const floor = baseline.entries.length;

  let state = baseline.state;
  let log: readonly LogEntry[] = baseline.entries;
  let events: readonly GameEvent[] = log.flatMap((entry) => entry.events);
  /** Undone steps, the next one to redo last. */
  let redoStack: readonly (readonly LogEntry[])[] = [];
  let version = 0;
  let views = new Map<Seat, GameState>();
  const listeners = new Set<MatchListener>();

  const commit = (
    next: GameState,
    nextLog: readonly LogEntry[],
    nextEvents: readonly GameEvent[],
  ) => {
    state = next;
    log = nextLog;
    events = nextEvents;
    views = new Map();
    version += 1;
    for (const listener of [...listeners]) listener();
  };

  /** The log index of the viewer's last undoable intent, or -1. */
  const undoPoint = () => {
    if (state.status.kind === "finished" && state.status.reason === "concede") return -1;
    for (let i = log.length - 1; i >= floor; i--) {
      if (log[i]!.intent.seat === viewer) return i;
    }
    return -1;
  };

  return {
    viewer,
    defs,
    rules,
    getState: () => state,
    getView(seat) {
      let view = views.get(seat);
      if (!view) {
        view = projectState(state, seat);
        views.set(seat, view);
      }
      return view;
    },
    legalIntents: (seat) => legalIntents(state, seat, defs, rules),
    check(intent) {
      const result = checkIntent(state, intent, defs, rules);
      return result.ok
        ? { ok: true }
        : { ok: false, error: { code: result.error.code, message: result.error.message } };
    },
    dispatch(intent) {
      let result: ReturnType<typeof applyIntent>;
      try {
        result = applyIntent(state, intent, defs, rules);
      } catch (error) {
        if (isIllegalIntentError(error)) {
          return { ok: false, error: { code: error.code, message: error.message } };
        }
        throw error;
      }
      redoStack = [];
      commit(
        result.state,
        [...log, { intent: result.intent, events: result.events }],
        [...events, ...result.events],
      );
      return { ok: true };
    },
    getLog: () => log,
    getEvents: () => events,
    undo() {
      const cut = undoPoint();
      if (cut < 0) return false;
      const kept = log.slice(floor, cut).map((entry) => entry.intent);
      const rebuilt = apply(baseline.state, kept);
      redoStack = [...redoStack, log.slice(cut)];
      const nextLog = [...baseline.entries, ...rebuilt.entries];
      commit(
        rebuilt.state,
        nextLog,
        nextLog.flatMap((entry) => entry.events),
      );
      return true;
    },
    redo() {
      const next = redoStack[redoStack.length - 1];
      if (!next) return false;
      const reapplied = apply(
        state,
        next.map((entry) => entry.intent),
      );
      redoStack = redoStack.slice(0, -1);
      commit(
        reapplied.state,
        [...log, ...reapplied.entries],
        [...events, ...reapplied.entries.flatMap((entry) => entry.events)],
      );
      return true;
    },
    canUndo: () => undoPoint() >= 0,
    canRedo: () => redoStack.length > 0,
    getVersion: () => version,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
