/**
 * Controller remoto do modo online (F7 I4, seção 5.4 de docs/online-architecture.md).
 *
 * Implementa `MatchController` sobre `OnlineConnection` + `MatchSnapshot` redigidos
 * pelo servidor: a UI reusa a mesa da prática sem enxergar estado completo, log de
 * outra pessoa ou intents ilegais locais. `dispatch` só enfileira (`queued`) com
 * `intentId`/`expectedSeq`; a próxima mensagem `state` do servidor atualiza
 * view/legal/log. Sem undo/redo/histórico/bot.
 */

import type { CardDefinitionMap, Intent, IntentInput, Seat } from "@/lib/sim/engine";
import { DEFAULT_RULES, decisionKind } from "@/lib/sim/engine";
import type { DeterminizePool } from "@/lib/sim/ai";
import {
  PROTOCOL_VERSION,
  type MatchClocks,
  type MatchSnapshot,
  type PresenceView,
  type RematchView,
  type ServerMessage,
} from "@/lib/sim/online";
import type { ConnectionStatus, OnlineConnection } from "@/lib/sim/online/connection";
import type { DispatchResult, LogEntry, MatchController, MatchHistory } from "./match-controller";

export interface RemoteMatchControllerOptions {
  readonly connection: OnlineConnection;
  readonly roomCode: string;
  readonly seat: Seat;
  readonly initial: MatchSnapshot;
  readonly onSnapshot?: (snapshot: MatchSnapshot) => void;
}

export interface RemoteMatchController extends MatchController {
  readonly online: true;
  /** Advances with a server message (state/welcome/matchStart/presence/rematch/rejected). */
  applyServerMessage(message: ServerMessage): void;
  getConnection(): { readonly status: ConnectionStatus; readonly pendingIntentId: string | null };
  getLastRejection(): {
    readonly nonce: number;
    readonly code: string;
    readonly message: string;
  } | null;
  getLastLocalIntent(): {
    readonly intentId: string;
    readonly intent: Intent;
    readonly sentAt: number;
  } | null;
  getClocks(): MatchClocks;
  getPresence(): PresenceView;
  getRematch(): RematchView;
  requestRematch(): void;
}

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

function newIntentId(): string {
  const crypto = globalThis.crypto as { randomUUID?: () => string } | undefined;
  if (typeof crypto?.randomUUID === "function") return crypto.randomUUID();
  return `intent-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createRemoteMatchController(
  options: RemoteMatchControllerOptions,
): RemoteMatchController {
  const { connection, seat, onSnapshot } = options;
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
  let pending: {
    readonly intentId: string;
    readonly intent: Intent;
    readonly expectedSeq: number;
    readonly sentAt: number;
  } | null = null;
  let lastLocal: {
    readonly intentId: string;
    readonly intent: Intent;
    readonly sentAt: number;
  } | null = null;

  const notify = () => {
    version += 1;
    for (const listener of [...listeners]) listener();
  };

  const setSnapshot = (next: MatchSnapshot, settings: { clearPending?: boolean } = {}) => {
    snapshot = next;
    defs = { ...next.defs };
    if (settings.clearPending === true) pending = null;
    notify();
    onSnapshot?.(next);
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
        setSnapshot(incoming, { clearPending: true });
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
        };
        const advanced = pending !== null && message.seq > pending.expectedSeq;
        if (advanced) pending = null;
        setSnapshot(next);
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
        if (stale) {
          notify();
          return;
        }
        rejectionNonce += 1;
        lastRejection = {
          nonce: rejectionNonce,
          code: message.code,
          message: message.message,
        };
        notify();
        return;
      }
      case "presence": {
        snapshot = { ...snapshot, presence: message.presence };
        notify();
        return;
      }
      case "rematch": {
        snapshot = { ...snapshot, rematch: message.rematch };
        notify();
        return;
      }
      case "room":
      case "queue":
      case "pong":
      case "error":
        return;
      default: {
        const unreachable: never = message;
        void unreachable;
      }
    }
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
      const intentId = newIntentId();
      const expectedSeq = snapshot.seq;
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
      return { ok: true, queued: true };
    },
    getLog: () => logEntries(),
    getEvents: eventsList,
    undo: () => false,
    redo: () => false,
    canUndo: () => false,
    canRedo: () => false,
    getHistory: () => EMPTY_HISTORY,
    exportHistory: () => EMPTY_EXPORT,
    goToStep: () => false,
    attachBot: () => () => undefined,
    isBotThinking: () => false,
    getBotDeadline: () => null,
    getBotError: () => null,
    retryBot: () => undefined,
    setAutoResolveTriggers: () => undefined,
    getAutoResolveTriggers: () => false,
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
    requestRematch() {
      if (connection.status !== "connected") return;
      connection.send({ type: "rematch", v: PROTOCOL_VERSION });
    },
  };
  return controller;
}
