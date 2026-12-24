/**
 * Implementação do controller remoto do modo online (F7 I4): snapshot
 * redigido, guarda de `seq`, dispatch enfileirado (`queued`), assessoria de
 * `check`, rejeições e leitura de clocks/presença/rematch. Ações específicas
 * de feature vivem nas extensões em `extensions/` via `extensions/index.ts`.
 */

import type { CardDefinitionMap, Intent, IntentInput, Seat } from "@/lib/sim/engine";
import { DEFAULT_RULES, decisionKind } from "@/lib/sim/engine";
import type { DeterminizePool } from "@/lib/sim/ai";
import {
  PROTOCOL_VERSION,
  type ClientMessage,
  type MatchSnapshot,
  type ServerMessage,
} from "@/lib/sim/online";
import { createAutoResolve } from "../auto-resolve";
import { createAutoResolveMemory } from "./auto-resolve-memory";
import { DEFAULT_MATCH_COSMETICS, EMPTY_ALT_ART } from "../table-decor";
import type { DispatchResult, HistoryStep, LogEntry, MatchHistory } from "../match-controller";
import { createRemoteExtensions } from "./extensions";
import { createSeriesExtension } from "./extensions/series";
import type {
  LocalRemoteIntent,
  PendingRemoteIntent,
  RejectedHandlingContext,
  RemoteControllerExtensionApi,
  RemoteMatchController,
  RemoteMatchControllerOptions,
} from "./types";

/** Depois disso, um clique em Resolve manda outro passe para o mesmo estado. */
const PASS_RESEND_AFTER_MS = 5_000;

const EMPTY_HISTORY: MatchHistory = { steps: [], position: 0, total: 0 };
const EMPTY_EXPORT: { readonly intents: readonly Intent[]; readonly applied: number } = {
  intents: [],
  applied: 0,
};

const EMPTY_POOL: DeterminizePool = {
  p1: { mainDeck: [], runeDeck: [] },
  p2: { mainDeck: [], runeDeck: [] },
};

const otherSeat = (seat: Seat): Seat => (seat === "p1" ? "p2" : "p1");

/** A fresh matchStart never inherits the previous match's Ranked result (#1241). */
function withoutRankedResult(snapshot: MatchSnapshot): MatchSnapshot {
  if (snapshot.rankedResult === undefined && snapshot.rankedResultError === undefined) {
    return snapshot;
  }
  const { rankedResult: staleResult, rankedResultError: staleError, ...rest } = snapshot;
  void staleResult;
  void staleError;
  return rest;
}

/** Stable representation of an intent, ignoring the transport-only `expectedSeq`. */
function normalizeIntent(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeIntent);
  if (typeof value !== "object" || value === null) return value;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([key, item]) => key !== "expectedSeq" && item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return Object.fromEntries(entries.map(([key, item]) => [key, normalizeIntent(item)]));
}

function sameIntent(a: IntentInput, b: IntentInput): boolean {
  return JSON.stringify(normalizeIntent(a)) === JSON.stringify(normalizeIntent(b));
}

export function newIntentId(): string {
  const crypto = globalThis.crypto as { randomUUID?: () => string } | undefined;
  if (typeof crypto?.randomUUID === "function") return crypto.randomUUID();
  return `intent-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createRemoteMatchController(
  options: RemoteMatchControllerOptions,
): RemoteMatchController {
  const { connection, seat, onSnapshot } = options;
  const series = createSeriesExtension();
  const extensions = createRemoteExtensions(series);
  let snapshot = options.initial;
  let defs: CardDefinitionMap = { ...snapshot.defs };
  let version = 0;
  const listeners = new Set<() => void>();
  let cachedLog: {
    readonly source: MatchSnapshot["log"];
    readonly entries: readonly LogEntry[];
  } | null = null;
  let cachedEvents: {
    readonly source: MatchSnapshot["log"];
    readonly events: ReturnType<RemoteMatchController["getEvents"]>;
  } | null = null;
  let lastRejection: {
    readonly nonce: number;
    readonly code: string;
    readonly message: string;
  } | null = null;
  let rejectionNonce = 0;
  let pending: PendingRemoteIntent | null = null;
  let lastLocal: LocalRemoteIntent | null = null;
  let pendingHistory: { readonly intentId: string; readonly expectedSeq: number } | null = null;
  let cachedHistory: {
    readonly source: MatchSnapshot;
    readonly value: MatchHistory;
  } | null = null;

  const notify = () => {
    version += 1;
    for (const listener of [...listeners]) listener();
  };

  const memory = options.autoResolveMemory ?? createAutoResolveMemory();
  /** O socket caiu e o servidor ainda não mandou o estado de novo. */
  let outOfSync = false;
  const stateKey = () => `${snapshot.matchId}:${snapshot.seq}`;
  const heldKey = (itemId: string) => `${snapshot.matchId}:${itemId}`;

  // #1439: a mesma regra da partida local, mas o item do oponente sempre
  // espera (passar na hora contaria a ele que não há resposta) e só conta o
  // estado confirmado pelo servidor, um passe por estado.
  const autoResolve = createAutoResolve({
    viewer: seat,
    getState: () => snapshot.view,
    legalIntents: () => snapshot.legal as IntentInput[],
    mayPassOpponentItem: () => false,
    isBlocked: () =>
      outOfSync ||
      connection.status !== "connected" ||
      pending !== null ||
      pendingHistory !== null ||
      memory.spent === stateKey(),
    pass: () => {
      const key = stateKey();
      if (controller.dispatch({ type: "passPriority", seat }).ok) memory.spent = key;
      notify();
    },
    notify: () => notify(),
    held: {
      has: (itemId) => memory.held.has(heldKey(itemId)),
      add: (itemId) => void memory.held.add(heldKey(itemId)),
      clear: () => memory.held.clear(),
    },
  });

  const setSnapshot = (next: MatchSnapshot, settings: { clearPending?: boolean } = {}) => {
    // Estado novo do servidor: a contagem anterior não vale mais.
    autoResolve.clear();
    outOfSync = false;
    snapshot = next;
    defs = { ...next.defs };
    if (settings.clearPending === true) pending = null;
    if (pendingHistory !== null && next.seq > pendingHistory.expectedSeq) pendingHistory = null;
    notify();
    onSnapshot?.(next);
    autoResolve.schedule();
  };

  const patchSnapshot = (patch: Partial<MatchSnapshot>) => {
    snapshot = { ...snapshot, ...patch };
    notify();
  };

  const api: RemoteControllerExtensionApi = {
    seat,
    connection,
    getSnapshot: () => snapshot,
    patchSnapshot,
    notify,
    getPendingIntent: () => pending,
    setPendingIntent: (next) => {
      pending = next;
    },
    getLastLocalIntent: () => lastLocal,
    setLastLocalIntent: (next) => {
      lastLocal = next;
    },
    sendClientMessage: (message: ClientMessage) => connection.send(message),
  };

  const logEntries = (): readonly LogEntry[] => {
    if (cachedLog !== null && cachedLog.source === snapshot.log) return cachedLog.entries;
    const entries = snapshot.log.map((entry) => ({
      intent: { type: entry.intent.type, seat: entry.intent.seat },
      events: entry.events,
      seen: {
        [seat]: entry.seen,
        [otherSeat(seat)]: {},
      } as LogEntry["seen"],
    }));
    cachedLog = { source: snapshot.log, entries };
    return entries;
  };
  const eventsList = () => {
    if (cachedEvents !== null && cachedEvents.source === snapshot.log) return cachedEvents.events;
    const events = snapshot.log.flatMap((entry) => entry.events);
    cachedEvents = { source: snapshot.log, events };
    return events;
  };
  const emptyLegal: IntentInput[] = [];

  const applyServerMessage = (message: ServerMessage): void => {
    switch (message.type) {
      case "welcome": {
        if (message.snapshot === undefined) return;
        const incoming = message.snapshot;
        if (incoming.matchId === snapshot.matchId && incoming.seq < snapshot.seq) return;
        setSnapshot(incoming, { clearPending: true });
        return;
      }
      case "matchStart": {
        const incoming = message.snapshot;
        if (incoming.matchId === snapshot.matchId && incoming.seq <= snapshot.seq) return;
        if (incoming.matchId !== snapshot.matchId) {
          lastRejection = null;
        }
        setSnapshot(withoutRankedResult(incoming), { clearPending: true });
        return;
      }
      case "state": {
        if (message.matchId !== snapshot.matchId) return;
        if (message.seq <= snapshot.seq) return;
        const next: MatchSnapshot = {
          ...snapshot,
          seq: message.seq,
          view: message.view,
          legal: message.legal,
          defs: { ...defs, ...message.defsAdded },
          log: [...snapshot.log, message.entry],
          clocks: message.clocks,
          presence: message.presence,
          rematch: message.rematch,
          ...(message.history === undefined ? {} : { history: message.history }),
          ...(message.cosmetics === undefined ? {} : { cosmetics: message.cosmetics }),
          ...(message.altArt === undefined ? {} : { altArt: message.altArt }),
        };
        const advanced = pending !== null && message.seq > pending.expectedSeq;
        if (advanced) pending = null;
        if (pendingHistory !== null && message.seq > pendingHistory.expectedSeq) {
          pendingHistory = null;
        }
        setSnapshot(next);
        return;
      }
      case "stateSync": {
        const incoming = message.snapshot;
        if (incoming.matchId !== snapshot.matchId) return;
        if (incoming.seq <= snapshot.seq) return;
        // Só o Undo/Redo manda `stateSync`: o passe não pode desfazer o Undo.
        autoResolve.clear();
        memory.held.clear();
        memory.spent = `${incoming.matchId}:${incoming.seq}`;
        setSnapshot(incoming, { clearPending: true });
        return;
      }
      case "rejected": {
        const stale =
          message.code === "stale_seq" &&
          (snapshot.seq >= message.seq || (pending !== null && snapshot.seq > pending.expectedSeq));
        if (
          pending !== null &&
          (message.intentId === undefined || message.intentId === pending.intentId)
        ) {
          pending = null;
        }
        if (
          pendingHistory !== null &&
          (message.intentId === undefined || message.intentId === pendingHistory.intentId)
        ) {
          pendingHistory = null;
        }
        const context: RejectedHandlingContext = { message, stale };
        for (const extension of extensions) {
          if (extension.handleRejected?.(context, api) === true) return;
        }
        if (stale) {
          notify();
          autoResolve.schedule();
          return;
        }
        rejectionNonce += 1;
        lastRejection = {
          nonce: rejectionNonce,
          code: message.code,
          message: message.message,
        };
        notify();
        autoResolve.schedule();
        return;
      }
      case "presence": {
        snapshot = { ...snapshot, presence: message.presence };
        notify();
        return;
      }
      case "clocks": {
        snapshot = { ...snapshot, clocks: message.clocks };
        notify();
        return;
      }
      case "rematch":
      case "room":
      case "queue":
      case "rankedResult":
      case "series":
      case "pong":
      case "error": {
        for (const extension of extensions) {
          if (extension.handleServerMessage?.(message, api) === true) return;
        }
        return;
      }
      default: {
        const unreachable: never = message;
        void unreachable;
      }
    }
  };

  const canUndo = (): boolean =>
    snapshot.practice === true &&
    snapshot.history.canUndo &&
    snapshot.view.status.kind !== "finished";

  const canRedo = (): boolean =>
    snapshot.practice === true &&
    snapshot.history.canRedo &&
    snapshot.view.status.kind !== "finished";

  const historyEntries = (): readonly LogEntry[] => logEntries();

  const remoteHistory = (): MatchHistory => {
    if (snapshot.practice !== true) return EMPTY_HISTORY;
    if (cachedHistory !== null && cachedHistory.source === snapshot) return cachedHistory.value;
    const entries = historyEntries();
    let turn = 0;
    const steps: HistoryStep[] = entries.map((entry, index) => {
      const stepTurn = turn;
      for (const event of entry.events) if (event.kind === "turnStarted") turn += 1;
      return {
        index,
        seat: entry.intent.seat,
        turn: stepTurn,
        entries: [entry],
        start: index,
        end: index + 1,
        applied: true,
        current: index === entries.length - 1,
      };
    });
    const value: MatchHistory = {
      steps,
      position: snapshot.history.position,
      total: snapshot.history.total,
    };
    cachedHistory = { source: snapshot, value };
    return value;
  };

  const sendHistory = (type: "undo" | "redo"): boolean => {
    if (connection.status !== "connected") return false;
    if (type === "undo" ? !canUndo() : !canRedo()) return false;
    const expectedSeq = snapshot.seq;
    if (pendingHistory !== null && pendingHistory.expectedSeq === expectedSeq) return false;
    const intentId = newIntentId();
    const sent = connection.send(
      type === "undo"
        ? { type: "undo", v: PROTOCOL_VERSION, intentId, expectedSeq }
        : { type: "redo", v: PROTOCOL_VERSION, intentId, expectedSeq },
    );
    if (!sent) return false;
    pendingHistory = { intentId, expectedSeq };
    notify();
    return true;
  };

  const controller: RemoteMatchController = {
    viewer: seat,
    online: true,
    get defs() {
      return defs;
    },
    pool: EMPTY_POOL,
    rules: DEFAULT_RULES,
    getState: () => snapshot.view,
    getView(target: Seat) {
      if (target !== seat) {
        throw new Error(`The online controller only exposes the ${seat} view.`);
      }
      return snapshot.view;
    },
    legalIntents(target: Seat): IntentInput[] {
      return target === seat ? (snapshot.legal as IntentInput[]) : emptyLegal;
    },
    check(intent: IntentInput): DispatchResult {
      try {
        if (intent.type === "decide") {
          const decision = snapshot.view.pendingDecision;
          if (decision === null || decision.seat !== seat || decision.id !== intent.decisionId) {
            return { ok: true };
          }
          const kind = decisionKind(decision.kind, DEFAULT_RULES);
          const parsed = kind.answerSchema.safeParse(intent.answer);
          if (!parsed.success) {
            return {
              ok: false,
              error: {
                code: "invalid_intent",
                message: "That answer is not valid for this decision.",
              },
            };
          }
          if (!kind.isLegal(snapshot.view, decision, parsed.data)) {
            return {
              ok: false,
              error: {
                code: "invalid_target",
                message: "That answer is not legal for this decision.",
              },
            };
          }
          return { ok: true };
        }
        if (snapshot.legal.some((legal) => sameIntent(legal, intent))) return { ok: true };
        return {
          ok: false,
          error: { code: "invalid_intent", message: "That move is not legal right now." },
        };
      } catch {
        return { ok: true };
      }
    },
    dispatch(intent: IntentInput): DispatchResult {
      if (connection.status !== "connected") {
        return {
          ok: false,
          error: { code: "offline", message: "Not connected to the game server." },
        };
      }
      // #1439: um passe deste estado já está a caminho (o automático ou um clique).
      // Só por um tempo: um `error` do servidor não solta o pendente, e o clique
      // não pode morrer. Um repetido o servidor recusa por `stale_seq`.
      if (
        intent.type === "passPriority" &&
        pending?.intent.type === "passPriority" &&
        pending.expectedSeq === snapshot.seq &&
        Date.now() - pending.sentAt < PASS_RESEND_AFTER_MS
      ) {
        return { ok: true, queued: true };
      }
      const intentId = newIntentId();
      const expectedSeq = snapshot.seq;
      const wasCounting = autoResolve.getAutoPass() !== null;
      autoResolve.clear();
      const sentAt = Date.now();
      const sent = connection.send({
        type: "intent",
        v: PROTOCOL_VERSION,
        intentId,
        expectedSeq,
        intent,
      });
      if (!sent) {
        return {
          ok: false,
          error: { code: "offline", message: "Not connected to the game server." },
        };
      }
      const canonical = {
        ...intent,
        seat: intent.seat,
      } as Intent;
      pending = { intentId, intent: canonical, expectedSeq, sentAt };
      lastLocal = { intentId, intent: canonical, sentAt };
      // A contagem cancelada sai do botão já, sem esperar o servidor.
      if (wasCounting) notify();
      return { ok: true, queued: true };
    },
    getLog: () => logEntries(),
    getEvents: eventsList,
    undo: () => sendHistory("undo"),
    redo: () => sendHistory("redo"),
    canUndo,
    canRedo,
    getHistory: remoteHistory,
    exportHistory: () => EMPTY_EXPORT,
    goToStep: () => false,
    attachBot: () => () => undefined,
    isBotThinking: () => false,
    getBotDeadline: () => null,
    getBotError: () => null,
    retryBot: () => undefined,
    setAutoResolveTriggers: (enabled) => autoResolve.setMode(enabled ? "on" : "off"),
    getAutoResolveTriggers: () => autoResolve.getMode() !== "off",
    setAutoResolvePacer: (pacer) => autoResolve.setPacer(pacer),
    setAutoResolveMode: (mode) => autoResolve.setMode(mode),
    getAutoPass: () => autoResolve.getAutoPass(),
    holdAutoResolve: () => autoResolve.hold(),
    setAutoResolvePaused: (paused) => autoResolve.setPaused(paused),
    setAutoResolveResponding: (responding) => autoResolve.setResponding(responding),
    connectionLost() {
      outOfSync = true;
      autoResolve.clear();
      notify();
    },
    getVersion: () => version,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    applyServerMessage,
    getConnection: () => ({
      status: connection.status,
      pendingIntentId: pending?.intentId ?? null,
    }),
    getLastRejection: () => lastRejection,
    getLastLocalIntent: () => lastLocal,
    getClocks: () => snapshot.clocks,
    getPresence: () => snapshot.presence,
    getRematch: () => snapshot.rematch,
    getCosmetics: () => snapshot.cosmetics ?? DEFAULT_MATCH_COSMETICS,
    getAltArt: () => snapshot.altArt ?? EMPTY_ALT_ART,
    getRankedResult: () => {
      const result = snapshot.rankedResult;
      if (result === undefined || result.matchId !== snapshot.matchId) return null;
      return result;
    },
    getRankedResultError: () => snapshot.rankedResultError ?? null,
    requestRematch() {
      if (connection.status !== "connected") return;
      connection.send({ type: "rematch", v: PROTOCOL_VERSION });
    },
    getSeries: () => series.get(),
    sendSeriesReady: (changes) => series.ready(changes, api),
    sendSeriesUnready: () => series.unready(api),
    concedeSeries: () => series.concede(api),
  };
  return controller;
}
