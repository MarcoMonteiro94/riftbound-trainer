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
import { AUTO_RESOLVE_DELAY_MS, AUTO_RESOLVE_HOLD_MS } from "./auto-resolve-pacer";
import { DEFAULT_BOT_TIMEOUT_MS } from "./bot-runner";
import { seenCards, type SeenCards } from "./log";
import {
  activatedAbilitiesOf,
  applyIntent,
  checkIntent,
  createGame,
  DEFAULT_RULES,
  isAddAbility,
  isIllegalIntentError,
  legalIntents,
  projectState,
  type CardDefinitionMap,
  type CardInstanceId,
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
  /** #1295: a ready state used as the baseline (the full-board fixture scenario). */
  readonly baselineState?: GameState;
  /**
   * Retoma uma partida salva (#600): o log de intents depois do baseline,
   * inclusive o futuro desfeito, e quantos deles estão aplicados. Lança como
   * `replay` se o log não vale mais; quem chama volta para uma partida nova.
   */
  readonly resume?: ResumeHistory;
  /**
   * Liga o Auto resolve (#641, #1285): com a Priority no viewer, ele passa sozinho
   * quando o topo da chain é dele ou quando é do oponente e não há resposta legal.
   * Desligado por padrão.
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

/**
 * Ritmo de um passe automático: agenda `run` e devolve como cancelá-lo (#1285).
 * `holdMs` é a janela do Hold (#1296): o tempo exato, sem "Skip animation".
 */
export interface AutoResolvePacer {
  schedule(run: () => void, holdMs?: number): () => void;
}

/** A escolha do Setup (#1296). */
export type AutoResolveMode = "off" | "on" | "hold";

/** O passe automático que está contando o tempo, para o botão principal (#1296). */
export interface AutoPass {
  /** O item do topo da Chain que o passe deixa seguir. */
  readonly itemId: string;
  /** "hold": o viewer pode parar; "resolving": só mostra o tempo. */
  readonly kind: "hold" | "resolving";
  readonly delayMs: number;
  /** Muda a cada contagem nova: a UI recomeça a animação do zero. */
  readonly cycle: number;
  /** Parado (modal aberto ou aba escondida); recomeça do zero depois. */
  readonly paused: boolean;
}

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
  /** Liga/desliga o Auto resolve (#641, #1285): passou a valer na hora. */
  setAutoResolveTriggers(enabled: boolean): void;
  getAutoResolveTriggers(): boolean;
  /** Off, On ou Hold (#1296); `setAutoResolveTriggers` é o atalho para On/Off. */
  setAutoResolveMode(mode: AutoResolveMode): void;
  /** A contagem em andamento (ou parada), ou `null`. A referência só muda quando ela muda. */
  getAutoPass(): AutoPass | null;
  /** "Hold" (#1296): o item que está contando passa a esperar o jogador. False se não há o que segurar. */
  holdAutoResolve(): boolean;
  /** Para a contagem (modal, aba escondida); `false` recomeça do zero a que estava esperando. */
  setAutoResolvePaused(paused: boolean): void;
  /**
   * A barra de jogada aberta (o jogador está respondendo): para só a contagem do
   * Hold, que recomeça do zero quando ela fecha. O On segue no ritmo normal.
   */
  setAutoResolveResponding(responding: boolean): void;
  /**
   * Instala o ritmo dos passes automáticos (#1285): o pacer agenda cada passe e devolve
   * o cancelamento; `null` aplica na hora (padrão dos testes e do motor puro).
   */
  setAutoResolvePacer(pacer: AutoResolvePacer | null): void;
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
  const baseline =
    options.baselineState === undefined
      ? apply(createGame(config, defs, rules), options.initialIntents ?? [])
      : { state: options.baselineState, entries: [] as LogEntry[] };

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
  let autoMode: AutoResolveMode = options.autoResolveTriggers ? "on" : "off";
  let autoResolvePacer: AutoResolvePacer | null = null;
  let cancelAutoPass: (() => void) | null = null;
  let autoPass: AutoPass | null = null;
  let autoCycle = 0;
  let autoPaused = false;
  let autoResponding = false;
  /** Há um passe que só espera o fim da pausa. */
  let autoParked = false;
  /** Itens do viewer segurados com Hold: só eles esperam o clique em Resolve. */
  const heldItems = new Set<string>();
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
    clearAutoPass();
    heldItems.clear();
    if (target === appliedCount) return;
    const records =
      direction === "back" ? history.slice(0, target) : history.slice(appliedCount, target);
    const intents = records.map((record) => record.entry.intent as Intent);
    const next =
      direction === "back" ? apply(baseline.state, intents).state : apply(state, intents).state;
    appliedCount = target;
    commit(next);
  };

  /**
   * O que conta como resposta legal (#1285): uma Reaction jogável ou uma habilidade
   * ativável de verdade. Passar, conceder e só adicionar recursos (runa ou habilidade
   * que só soma Energy/Power) não contam; a lista continua vindo de `legalIntents`.
   */
  const countsAsResponse = (intent: IntentInput): boolean => {
    if (
      intent.type === "passPriority" ||
      intent.type === "concede" ||
      intent.type === "activateRune"
    ) {
      return false;
    }
    if (intent.type === "activateAbility") {
      const ability = activatedAbilitiesOf(
        state,
        defs,
        intent.sourceId as CardInstanceId,
        rules.effectProviders,
      ).find((candidate) => candidate.id === intent.abilityId);
      if (ability !== undefined && isAddAbility(ability)) return false;
    }
    return true;
  };

  /**
   * Auto resolve (#641, #1285): com a Priority no viewer, o passe sai sem clique
   * quando o item do topo é dele (gatilho, habilidade ou spell, com qualquer número
   * de itens na chain) ou quando é do oponente e não há resposta legal. Decisão
   * pendente, Pass Focus e End Turn esperam.
   */
  const autoResolvable = (): boolean => {
    if (autoMode === "off" || state.status.kind !== "playing" || state.pendingDecision !== null) {
      return false;
    }
    const { chain } = state;
    const top = chain.items.at(-1);
    if (top === undefined || chain.priority !== viewer || heldItems.has(top.id)) return false;
    const legal = legalIntents(state, viewer, defs, rules);
    if (!legal.some((intent) => intent.type === "passPriority")) return false;
    if (top.controller === viewer) return true;
    return !legal.some(countsAsResponse);
  };

  function clearAutoPass() {
    cancelAutoPass?.();
    cancelAutoPass = null;
    autoPass = null;
    autoParked = false;
  }

  function scheduleAutoPass() {
    if (cancelAutoPass !== null || !autoResolvable()) return;
    if (autoPaused && autoResolvePacer === null) {
      autoParked = true;
      return;
    }
    if (autoResolvePacer === null) {
      dispatchIntent({ type: "passPriority", seat: viewer }, true);
      return;
    }
    const top = state.chain.items.at(-1)!;
    const hold = autoMode === "hold" && top.controller === viewer;
    autoCycle += 1;
    const paused = autoPaused || (hold && autoResponding);
    autoPass = {
      itemId: top.id,
      kind: hold ? "hold" : "resolving",
      delayMs: hold ? AUTO_RESOLVE_HOLD_MS : AUTO_RESOLVE_DELAY_MS,
      cycle: autoCycle,
      paused,
    };
    if (paused) {
      autoParked = true;
      notify();
      return;
    }
    const scheduledState = state;
    let ran = false;
    const cancel = autoResolvePacer.schedule(
      () => {
        ran = true;
        cancelAutoPass = null;
        autoPass = null;
        if (state !== scheduledState || !autoResolvable()) return notify();
        dispatchIntent({ type: "passPriority", seat: viewer }, true);
      },
      hold ? AUTO_RESOLVE_HOLD_MS : undefined,
    );
    if (ran) return;
    cancelAutoPass = cancel;
    notify();
  }

  /** Para ou recomeça a contagem depois de uma mudança de modal, aba ou barra de jogada. */
  function refreshAutoPause() {
    const paused = autoPaused || (autoResponding && autoPass?.kind === "hold");
    if (paused) {
      if (cancelAutoPass === null) return;
      cancelAutoPass();
      cancelAutoPass = null;
      autoParked = true;
      if (autoPass !== null) autoPass = { ...autoPass, paused: true };
      notify();
      return;
    }
    if (!autoParked) return;
    autoParked = false;
    autoPass = null;
    notify();
    scheduleAutoPass();
  }

  function dispatchIntent(intent: IntentInput, auto: boolean): DispatchResult {
    clearAutoPass();
    let result: ReturnType<typeof applyIntent>;
    try {
      result = applyIntent(state, intent, defs, rules);
    } catch (error) {
      if (isIllegalIntentError(error)) {
        scheduleAutoPass();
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
    scheduleAutoPass();
    return { ok: true };
  }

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
      controller.setAutoResolveMode(enabled ? "on" : "off");
    },
    getAutoResolveTriggers: () => autoMode !== "off",
    setAutoResolveMode(mode) {
      if (mode !== autoMode) {
        autoMode = mode;
        if (mode === "off") heldItems.clear();
        clearAutoPass();
        notify();
      }
      scheduleAutoPass();
    },
    getAutoPass: () => autoPass,
    holdAutoResolve() {
      if (autoPass?.kind !== "hold") return false;
      heldItems.add(autoPass.itemId);
      clearAutoPass();
      notify();
      return true;
    },
    setAutoResolvePaused(paused) {
      if (paused === autoPaused) return;
      autoPaused = paused;
      refreshAutoPause();
    },
    setAutoResolveResponding(responding) {
      if (responding === autoResponding) return;
      autoResponding = responding;
      refreshAutoPause();
    },
    setAutoResolvePacer(next) {
      clearAutoPass();
      autoResolvePacer = next;
      if (next !== null) scheduleAutoPass();
    },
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
