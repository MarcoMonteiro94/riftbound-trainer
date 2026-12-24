/**
 * Controller remoto de espectador (F7 I9c): implementa `MatchController`
 * somente-leitura sobre snapshots de `projectSpectatorState`. Não há assento,
 * `legal` é sempre `[]` e nenhuma ação sai pela conexão; o resto (view, log,
 * defs, presence, rematch) só avança quando o servidor manda `state`,
 * `matchStart`, `presence` ou `rematch`.
 */

import type { CardDefinitionMap, IntentInput } from "@/lib/sim/engine";
import { DEFAULT_RULES } from "@/lib/sim/engine";
import type { DeterminizePool } from "@/lib/sim/ai";
import type { AltArtMap, MatchCosmetics, MatchSnapshot, ServerMessage } from "@/lib/sim/online";
import type { ConnectionStatus, OnlineConnection } from "@/lib/sim/online/connection";
import { DEFAULT_MATCH_COSMETICS, EMPTY_ALT_ART } from "../table-decor";
import { latchSeatNames, resolveSeatNames, type SeatNames } from "../seat-names";
import type { DispatchResult, LogEntry, MatchController, MatchHistory } from "../match-controller";

const EMPTY_HISTORY: MatchHistory = { steps: [], position: 0, total: 0 };
const EMPTY_EXPORT: { readonly intents: readonly never[]; readonly applied: number } = {
  intents: [],
  applied: 0,
};
const EMPTY_POOL: DeterminizePool = {
  p1: { mainDeck: [], runeDeck: [] },
  p2: { mainDeck: [], runeDeck: [] },
};
const EMPTY_LEGAL: IntentInput[] = [];
const READ_ONLY_MESSAGE = "Spectators can only watch.";

export interface SpectatorMatchControllerOptions {
  readonly connection: OnlineConnection;
  readonly initial: MatchSnapshot;
  readonly onSnapshot?: (snapshot: MatchSnapshot) => void;
}

export interface SpectatorMatchController extends MatchController {
  readonly spectator: true;
  readonly online: true;
  applyServerMessage(message: ServerMessage): void;
  getSpectatorView(): ReturnType<MatchController["getView"]>;
  getConnection(): { readonly status: ConnectionStatus; readonly pendingIntentId: string | null };
  getLastRejection(): null;
  getLastLocalIntent(): null;
  getClocks(): MatchSnapshot["clocks"];
  getPresence(): MatchSnapshot["presence"];
  /** Nomes por assento, guardados mesmo se o jogador cair (#1366). */
  getSeatNames(): SeatNames;
  getRematch(): MatchSnapshot["rematch"];
  getCosmetics(): MatchCosmetics;
  getAltArt(): AltArtMap;
  requestRematch(): void;
}

export function createSpectatorMatchController(
  options: SpectatorMatchControllerOptions,
): SpectatorMatchController {
  const { connection, onSnapshot } = options;
  let snapshot = options.initial;
  let defs: CardDefinitionMap = { ...snapshot.defs };
  let version = 0;
  let cachedLog: {
    readonly source: MatchSnapshot["log"];
    readonly entries: readonly LogEntry[];
  } | null = null;
  let cachedEvents: {
    readonly source: MatchSnapshot["log"];
    readonly events: ReturnType<MatchController["getEvents"]>;
  } | null = null;
  const listeners = new Set<() => void>();
  const rawNames = () => ({
    p1: snapshot.presence.seats.p1.name,
    p2: snapshot.presence.seats.p2.name,
  });
  let latched = latchSeatNames({}, rawNames());
  let seatNames = resolveSeatNames(latched);
  let namedMatch = snapshot.matchId;

  const notify = () => {
    const next = latchSeatNames(namedMatch === snapshot.matchId ? latched : {}, rawNames());
    namedMatch = snapshot.matchId;
    if (next !== latched) {
      latched = next;
      seatNames = resolveSeatNames(latched);
    }
    version += 1;
    for (const listener of [...listeners]) listener();
  };

  const setSnapshot = (next: MatchSnapshot) => {
    snapshot = next;
    defs = { ...next.defs };
    notify();
    onSnapshot?.(next);
  };

  const logEntries = (): readonly LogEntry[] => {
    if (cachedLog !== null && cachedLog.source === snapshot.log) return cachedLog.entries;
    const entries = snapshot.log.map((entry) => ({
      intent: { type: entry.intent.type, seat: entry.intent.seat },
      events: entry.events,
      seen: { p1: {}, p2: {} } as LogEntry["seen"],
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

  const applyServerMessage = (message: ServerMessage): void => {
    switch (message.type) {
      case "welcome": {
        if (message.snapshot === undefined) return;
        const incoming = message.snapshot;
        if (incoming.matchId === snapshot.matchId && incoming.seq <= snapshot.seq) return;
        setSnapshot(incoming);
        return;
      }
      case "matchStart": {
        const incoming = message.snapshot;
        if (incoming.matchId === snapshot.matchId && incoming.seq <= snapshot.seq) return;
        setSnapshot(incoming);
        return;
      }
      case "state": {
        if (message.matchId !== snapshot.matchId) return;
        if (message.seq <= snapshot.seq) return;
        const next: MatchSnapshot = {
          ...snapshot,
          seq: message.seq,
          view: message.view,
          legal: [],
          defs: { ...defs, ...message.defsAdded },
          log: [...snapshot.log, message.entry],
          clocks: message.clocks,
          presence: message.presence,
          rematch: message.rematch,
          ...(message.history === undefined ? {} : { history: message.history }),
          ...(message.cosmetics === undefined ? {} : { cosmetics: message.cosmetics }),
          ...(message.altArt === undefined ? {} : { altArt: message.altArt }),
        };
        snapshot = next;
        defs = { ...next.defs };
        notify();
        onSnapshot?.(next);
        return;
      }
      case "stateSync": {
        const incoming = message.snapshot;
        if (incoming.matchId !== snapshot.matchId) return;
        if (incoming.seq <= snapshot.seq) return;
        setSnapshot({ ...incoming, legal: [] });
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
      case "rematch": {
        snapshot = { ...snapshot, rematch: message.rematch };
        notify();
        return;
      }
      case "rejected":
      case "room":
      case "queue":
      case "rankedResult":
      case "series":
      case "pong":
      case "error": {
        return;
      }
      default: {
        const unreachable: never = message;
        void unreachable;
      }
    }
  };

  return {
    spectator: true,
    online: true,
    // `MatchController` exige um seat nas leituras dos hooks; aqui não há
    // projeção de assento: `getView` sempre devolve a visão do espectador.
    viewer: "p1",
    get defs() {
      return defs;
    },
    pool: EMPTY_POOL,
    rules: DEFAULT_RULES,
    getState: () => snapshot.view,
    getView: () => snapshot.view,
    getSpectatorView: () => snapshot.view,
    legalIntents(): IntentInput[] {
      return EMPTY_LEGAL;
    },
    check(): DispatchResult {
      return { ok: false, error: { code: "offline", message: READ_ONLY_MESSAGE } };
    },
    dispatch(): DispatchResult {
      return { ok: false, error: { code: "offline", message: READ_ONLY_MESSAGE } };
    },
    getLog: logEntries,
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
    setAutoResolvePacer: () => undefined,
    setAutoResolveMode: () => undefined,
    getAutoPass: () => null,
    holdAutoResolve: () => false,
    setAutoResolvePaused: () => undefined,
    setAutoResolveResponding: () => undefined,
    getVersion: () => version,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    applyServerMessage,
    getConnection: () => ({ status: connection.status, pendingIntentId: null }),
    getLastRejection: () => null,
    getLastLocalIntent: () => null,
    getClocks: () => snapshot.clocks,
    getPresence: () => snapshot.presence,
    getSeatNames: () => seatNames,
    getRematch: () => snapshot.rematch,
    getCosmetics: () => snapshot.cosmetics ?? DEFAULT_MATCH_COSMETICS,
    getAltArt: () => snapshot.altArt ?? EMPTY_ALT_ART,
    requestRematch() {
      // Espectador não vota rematch nem envia mensagens de ação.
    },
  };
}
