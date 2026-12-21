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
  botInput,
  botRng,
  poolFromConfig,
  type BotInput,
  type DeterminizePool,
} from "@/lib/sim/ai";
import { DEFAULT_BOT_TIMEOUT_MS } from "./bot-runner";
import { seenCards, type SeenCards } from "./log";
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
  /**
   * Retoma uma partida salva (#600): o log de intents depois do baseline,
   * inclusive o futuro desfeito, e quantos deles estão aplicados. Lança como
   * `replay` se o log não vale mais; quem chama volta para uma partida nova.
   */
  readonly resume?: ResumeHistory;
  /**
   * Liga o auto-resolve (#641): quando só o viewer tem Priority e a chain tem um único
   * item, um gatilho obrigatório dele, o controller passa a Priority por ele. Desligado por padrão.
   */
  readonly autoResolveTriggers?: boolean;
}

/** The history after the baseline, as `exportHistory` saves it and `resume` reads it. */
export interface ResumeHistory {
  readonly intents: readonly IntentInput[];
  /** How many of `intents` are applied (the rest is the undone future). */
  readonly applied: number;
  /**
   * Indices into `intents` of automatic trigger passes (#641, #1139): they ride the
   * undo step of the intent before them instead of opening their own. Absent in
   * older saves, which then keep every viewer intent as a step.
   */
  readonly auto?: readonly number[];
}

/** The slice of an intent a log entry needs to group/label lines (online entries carry no more). */
export type LogIntent = Pick<Intent, "type" | "seat">;

/** One applied intent, in the canonical form the schema parsed, with its events. */
export interface LogEntry {
  readonly intent: LogIntent;
  readonly events: readonly GameEvent[];
  /**
   * What each seat saw of the cards the events name, right before and after
   * them (#669): a log formatted later still names a card that changed zones.
   */
  readonly seen: Readonly<Record<Seat, SeenCards>>;
}

/** The log entry of one applied intent, with what each seat saw of its cards. */
function logEntry(before: GameState, result: ReturnType<typeof applyIntent>): LogEntry {
  const seen = (seat: Seat) => seenCards(before, result.state, result.events, seat);
  return {
    intent: result.intent,
    events: result.events,
    seen: { p1: seen("p1"), p2: seen("p2") },
  };
}

/** One undo group of the timeline: a viewer intent plus the replies that followed it. */
export interface HistoryStep {
  /** 0-based position among the timeline's steps. */
  readonly index: number;
  /** The seat of the step's viewer intent. */
  readonly seat: Seat;
  /** The turn before the step's first intent (0 during setup). */
  readonly turn: number;
  /** The intent entries of the step, oldest first. */
  readonly entries: readonly LogEntry[];
  /** Applied entries up to the end of the step, in the history (after the baseline). */
  readonly start: number;
  readonly end: number;
  /** Whether the step is inside the state currently shown. */
  readonly applied: boolean;
  /** The last applied step (none before the first step or after rewinding to the baseline). */
  readonly current: boolean;
}

/** The match history: the undo steps after the baseline, including undone future steps. */
export interface MatchHistory {
  readonly steps: readonly HistoryStep[];
  /** Number of applied steps, from 0 to `total`. */
  readonly position: number;
  readonly total: number;
}

/** A rejected intent is a value, not an exception. */
export type DispatchErrorCode = IllegalIntentCode | "offline";

export type DispatchResult =
  | { readonly ok: true; readonly queued?: true; readonly error?: undefined }
  | {
      readonly ok: false;
      readonly error: { readonly code: DispatchErrorCode; readonly message: string };
    };

export type MatchListener = () => void;

/** A bot que joga um assento: o runner pede a jogada (de forma assíncrona). */
export interface BotRunnerLike {
  choose(input: BotInput): Promise<IntentInput>;
  cancel(): void;
  /** Teto de tempo por decisão em ms, quando o runner informa (para a contagem). */
  readonly timeoutMs?: number;
}

export interface AttachBotOptions {
  /**
   * Seed dos rngs do bot (`botRng`), à parte da seed da partida. O padrão é
   * sorteado aqui (o client pode; `ai` não); passe um valor para reproduzir.
   */
  readonly botSeed?: number;
}

export interface MatchController {
  readonly viewer: Seat;
  /** True for the remote online controller (F7): no undo/redo/history or local bots. */
  readonly online?: boolean;
  /** The match config the controller was created with, for UI hints such as the Rune Deck art. */
  readonly config?: GameConfigInput;
  /** The card definitions and rules the match runs with, for UI previews (cost, payment). */
  readonly defs: CardDefinitionMap;
  /** O pool público da partida (listas conhecidas) para os bots de busca. */
  readonly pool: DeterminizePool;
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
  /** The timeline steps after the baseline, with the applied position. */
  getHistory(): MatchHistory;
  /** Every intent after the baseline (undone future included), how many are applied, and the auto passes: what to save. */
  exportHistory(): {
    readonly intents: readonly Intent[];
    readonly applied: number;
    readonly auto?: readonly number[];
  };
  /**
   * Move to the state after `step` (0-based in `getHistory().steps`): backward
   * replays the kept prefix, forward applies the undone future. A new dispatch
   * after a rewind drops the future. False for a missing step or after a concede.
   */
  goToStep(step: number): boolean;
  /**
   * Faz `runner` jogar `seat`: sempre que o assento tem Priority ou uma decisão,
   * pede a jogada e a despacha. Qualquer mudança de estado (undo, redo, um
   * intent do jogador) cancela o pedido em andamento e descarta a resposta que
   * chegar depois. Devolve o detach.
   */
  attachBot(seat: Seat, runner: BotRunnerLike, options?: AttachBotOptions): () => void;
  /** Há um pedido de jogada em andamento. */
  isBotThinking(): boolean;
  /**
   * Prazo (epoch ms) do pedido de jogada mais próximo de estourar, para a
   * contagem da UI; `null` quando nenhum bot está pensando.
   */
  getBotDeadline(): number | null;
  /** O último erro de um bot (rejeição, intent ilegal) ou `null`; limpa na próxima mudança de estado. */
  getBotError(): Error | null;
  /**
   * Limpa o último erro do bot e pede de novo a jogada ao assento que tiver
   * algo a fazer ("Retry bot turn"). Não muda o estado nem o log.
   */
  retryBot(): void;
  /** Liga/desliga o auto-resolve dos gatilhos do viewer (#641); vale a partir do próximo dispatch. */
  setAutoResolveTriggers(enabled: boolean): void;
  getAutoResolveTriggers(): boolean;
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
      entries.push(logEntry(state, result));
      state = result.state;
    }
    return { state, entries };
  };

  // The baseline throws like `replay` on a bad config or prefix: a caller bug.
  const baseline = apply(createGame(config, defs, rules), options.initialIntents ?? []);

  interface HistoryRecord {
    readonly entry: LogEntry;
    /** The turn before this intent; kept with the entry so timeline labels survive rewind. */
    readonly turnBefore: number;
    /** Passe automático de um gatilho (#641): não abre um passo de undo, anda com o passo anterior. */
    readonly auto?: boolean;
  }

  /** Every intent after the baseline, including undone future steps. */
  let history: readonly HistoryRecord[] = [];
  /** How many entries of `history` are applied in the current state. */
  let appliedCount = 0;
  let state = baseline.state;
  if (options.resume) {
    const { intents, applied, auto = [] } = options.resume;
    if (!Number.isInteger(applied) || applied < 0 || applied > intents.length) {
      throw new Error(`resume: applied ${applied} is outside the ${intents.length} saved intents`);
    }
    const autoIndices = new Set<number>();
    for (const index of auto) {
      if (!Number.isInteger(index) || index < 0 || index >= intents.length) {
        throw new Error(`resume: auto ${index} is outside the ${intents.length} saved intents`);
      }
      autoIndices.add(index);
    }
    const records: HistoryRecord[] = [];
    let cursor = baseline.state;
    let atApplied = baseline.state;
    intents.forEach((input, index) => {
      if (index === applied) atApplied = cursor;
      const result = applyIntent(cursor, input, defs, rules);
      records.push({
        entry: logEntry(cursor, result),
        turnBefore: cursor.turn.number,
        ...(autoIndices.has(index) ? { auto: true } : {}),
      });
      cursor = result.state;
    });
    if (applied === intents.length) atApplied = cursor;
    history = records;
    appliedCount = applied;
    state = atApplied;
  }
  let log: readonly LogEntry[] = [
    ...baseline.entries,
    ...history.slice(0, appliedCount).map((record) => record.entry),
  ];
  let events: readonly GameEvent[] = log.flatMap((entry) => entry.events);
  let historySnapshot: MatchHistory | null = null;
  let version = 0;
  let autoResolve = options.autoResolveTriggers ?? false;
  let views = new Map<Seat, GameState>();
  const listeners = new Set<MatchListener>();

  interface BotSlot {
    readonly runner: BotRunnerLike;
    readonly botSeed: number;
    /** O token do pedido em andamento; mudar/limpar descarta a resposta. */
    pending: number | null;
    /** Quando o pedido em andamento estoura o teto do runner (epoch ms). */
    deadline: number | null;
  }
  const bots = new Map<Seat, BotSlot>();
  let requestCounter = 0;
  let botError: Error | null = null;

  const notify = () => {
    version += 1;
    for (const listener of [...listeners]) listener();
  };

  /** Cancela todo pedido em andamento: o estado mudou por fora do bot. */
  const cancelBots = () => {
    for (const slot of bots.values()) {
      if (slot.pending === null) continue;
      slot.pending = null;
      slot.deadline = null;
      slot.runner.cancel();
    }
  };

  const failBot = (error: unknown) => {
    botError = error instanceof Error ? error : new Error(String(error));
    notify();
  };

  const askBot = (seat: Seat, slot: BotSlot) => {
    const legal = legalIntents(state, seat, defs, rules);
    if (!legal.some((intent) => intent.type !== "concede")) return;
    const token = ++requestCounter;
    slot.pending = token;
    slot.deadline = Date.now() + (slot.runner.timeoutMs ?? DEFAULT_BOT_TIMEOUT_MS);
    // Quem mostra "bot pensando…" lê `isBotThinking`: avisa que o pedido abriu.
    notify();
    const input = botInput(state, seat, defs, {
      // The secret battlefield pick (#606) and the simultaneous mulligan (#1030) do not
      // depend on when the other seat acts: `seq` changes with the arrival order. The
      // mulligan keeps the setup salt of the sequential flow (0 for the First Player, 1
      // for the other seat) so seeded bots keep the same opening choice.
      rng: botRng(
        slot.botSeed,
        seat,
        state.turn.phase === "battlefield"
          ? 0
          : state.turn.phase === "mulligan"
            ? state.turn.firstPlayer === seat
              ? 0
              : 1
            : state.seq,
      ),
      rules,
      legal,
    });
    slot.runner.choose(input).then(
      (intent) => {
        if (slot.pending !== token) return;
        slot.pending = null;
        slot.deadline = null;
        if (intent.seat !== seat) {
          failBot(new Error(`The ${seat} bot answered for ${intent.seat}.`));
          return;
        }
        const result = controller.dispatch(intent);
        if (!result.ok)
          failBot(new Error(`The ${seat} bot chose an illegal move: ${result.error.message}`));
      },
      (error) => {
        if (slot.pending !== token) return;
        slot.pending = null;
        slot.deadline = null;
        failBot(error);
      },
    );
  };

  /** Pede a jogada a cada bot cujo assento tem algo a fazer e ainda não perguntou. */
  const askBots = () => {
    if (state.status.kind === "finished") return;
    for (const [seat, slot] of bots) {
      if (slot.pending === null) askBot(seat, slot);
    }
  };

  const refreshLog = () => {
    const applied = history.slice(0, appliedCount).map((record) => record.entry);
    log = [...baseline.entries, ...applied];
    events = log.flatMap((entry) => entry.events);
  };

  const commit = (next: GameState) => {
    state = next;
    refreshLog();
    historySnapshot = null;
    views = new Map();
    botError = null;
    cancelBots();
    notify();
    askBots();
  };

  /** A concession is final: no rewind, redo or timeline step crosses it. */
  const conceded = () => state.status.kind === "finished" && state.status.reason === "concede";

  /**
   * The undo steps: each viewer intent starts a step that owns the following
   * non-viewer replies until the next viewer intent. Entries before the first
   * viewer intent (e.g. a bot acting right after the baseline) cannot be undone
   * and stay applied as a locked prefix, matching `undo` on a truncated log.
   */
  const buildHistory = (): MatchHistory => {
    const firstViewer = history.findIndex((record) => record.entry.intent.seat === viewer);
    // The reveal of the secret battlefield picks (#606) is a point of no return: going back
    // across it would show the opponent's pick and let the viewer choose again.
    const revealed = history.findIndex((record) =>
      record.entry.events.some((event) => event.kind === "battlefieldsRevealed"),
    );
    const lock = Math.max(firstViewer < 0 ? history.length : firstViewer, revealed + 1);
    const starts: number[] = [];
    for (let i = lock; i < history.length; i++) {
      const record = history[i]!;
      if (record.entry.intent.seat === viewer && record.auto !== true) starts.push(i);
    }
    const ends = starts.map((_, i) => (i + 1 < starts.length ? starts[i + 1]! : history.length));
    let position = 0;
    while (position < ends.length && ends[position]! <= appliedCount) position += 1;
    const steps: HistoryStep[] = starts.map((start, index) => {
      const end = ends[index]!;
      return {
        index,
        seat: history[start]!.entry.intent.seat,
        turn: history[start]!.turnBefore,
        entries: history.slice(start, end).map((record) => record.entry),
        start,
        end,
        applied: end <= appliedCount,
        current: index === position - 1,
      };
    });
    historySnapshot = { steps, position, total: steps.length };
    return historySnapshot;
  };

  const historyOf = (): MatchHistory => historySnapshot ?? buildHistory();

  /** Move the applied prefix, replaying backward from the baseline or forward from here. */
  const moveTo = (target: number, direction: "back" | "forward") => {
    if (target === appliedCount) return;
    const records =
      direction === "back" ? history.slice(0, target) : history.slice(appliedCount, target);
    const intents = records.map((record) => record.entry.intent as Intent);
    const next =
      direction === "back" ? apply(baseline.state, intents).state : apply(state, intents).state;
    appliedCount = target;
    commit(next);
  };

  const isEquipActivation = (item: GameState["chain"]["items"][number]): boolean =>
    item.kind === "ability" &&
    item.origin === undefined &&
    item.abilityId?.startsWith("kw:equip:") === true;

  /**
   * #768: an activated ability (Azir, a Sand Soldier's) with nothing chosen: its
   * only remaining decisions come on resolution, so the pass needs no click.
   */
  const isTargetlessActivation = (item: GameState["chain"]["items"][number]): boolean =>
    item.kind === "ability" &&
    item.origin === undefined &&
    item.abilityId !== undefined &&
    Object.values(item.frame?.targets ?? {}).every((chosen) => chosen.length === 0);

  /** Gatilho obrigatório do viewer sozinho na chain, com a Priority dele: o passe sai sem clique (#641). */
  const autoResolvable = (): boolean => {
    if (!autoResolve || state.status.kind !== "playing" || state.pendingDecision) return false;
    const { chain } = state;
    const [item] = chain.items;
    return (
      chain.items.length === 1 &&
      // #764: your Equip activation too (its targets were already chosen; nothing is left to decide).
      (item!.origin === "triggered" || isEquipActivation(item!) || isTargetlessActivation(item!)) &&
      item!.controller === viewer &&
      chain.priority === viewer &&
      legalIntents(state, viewer, defs, rules).some((legal) => legal.type === "passPriority")
    );
  };

  const dispatchIntent = (intent: IntentInput, auto: boolean): DispatchResult => {
    let result: ReturnType<typeof applyIntent>;
    try {
      result = applyIntent(state, intent, defs, rules);
    } catch (error) {
      if (isIllegalIntentError(error)) {
        return { ok: false, error: { code: error.code, message: error.message } };
      }
      throw error;
    }
    const record: HistoryRecord = {
      entry: logEntry(state, result),
      turnBefore: state.turn.number,
      ...(auto ? { auto: true } : {}),
    };
    history = [...history.slice(0, appliedCount), record];
    appliedCount = history.length;
    commit(result.state);
    // Um passe automático pode revelar outro gatilho do viewer: repete até não haver mais.
    if (autoResolvable()) dispatchIntent({ type: "passPriority", seat: viewer }, true);
    return { ok: true };
  };

  const controller: MatchController = {
    viewer,
    config,
    defs,
    pool: poolFromConfig(config),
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
    dispatch: (intent) => dispatchIntent(intent, false),
    setAutoResolveTriggers(enabled) {
      autoResolve = enabled;
    },
    getAutoResolveTriggers: () => autoResolve,
    getLog: () => log,
    getEvents: () => events,
    undo() {
      if (!controller.canUndo()) return false;
      const current = historyOf().steps[historyOf().position - 1]!;
      moveTo(current.start, "back");
      return true;
    },
    redo() {
      if (!controller.canRedo()) return false;
      const next = historyOf().steps[historyOf().position]!;
      moveTo(next.end, "forward");
      return true;
    },
    canUndo: () => !conceded() && historyOf().position > 0,
    canRedo: () => !conceded() && historyOf().position < historyOf().total,
    getHistory: () => historyOf(),
    exportHistory: () => ({
      intents: history.map((record) => record.entry.intent as Intent),
      applied: appliedCount,
      auto: history.flatMap((record, index) => (record.auto === true ? [index] : [])),
    }),
    goToStep(step) {
      if (conceded()) return false;
      const target = historyOf().steps[step];
      if (!target) return false;
      if (target.end === appliedCount) return true;
      moveTo(target.end, target.end < appliedCount ? "back" : "forward");
      return true;
    },
    attachBot(seat, runner, attachOptions = {}) {
      bots.get(seat)?.runner.cancel();
      const slot: BotSlot = {
        runner,
        botSeed: attachOptions.botSeed ?? Math.floor(Math.random() * 0x100000000),
        pending: null,
        deadline: null,
      };
      bots.set(seat, slot);
      askBots();
      return () => {
        if (bots.get(seat) !== slot) return;
        bots.delete(seat);
        if (slot.pending !== null) {
          slot.pending = null;
          slot.deadline = null;
          runner.cancel();
        }
      };
    },
    isBotThinking: () => [...bots.values()].some((slot) => slot.pending !== null),
    getBotDeadline() {
      let earliest: number | null = null;
      for (const slot of bots.values()) {
        if (slot.pending === null || slot.deadline === null) continue;
        if (earliest === null || slot.deadline < earliest) earliest = slot.deadline;
      }
      return earliest;
    },
    getBotError: () => botError,
    retryBot() {
      if (state.status.kind === "finished") return;
      botError = null;
      notify();
      askBots();
    },
    getVersion: () => version,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  return controller;
}
