/**
 * Fase 7 Online — `MatchSession`: a autoridade de uma partida no servidor
 * (seção 5.2 de docs/online-architecture.md, D3/D4).
 *
 * Síncrona e pura em relação a transporte/relógio. Aplica intents pelo
 * caminho strict do engine (`resolveHandles` + `applyIntent`, nunca
 * `trusted`), confere o assento autenticado e `expectedSeq`, deduplica por
 * `intentId` e guarda o histórico interno só para redigir log/snapshots por
 * assento. Rejeição nenhuma avança estado, seq ou rng.
 */

import type { DeckList } from "@/lib/sim/cards/deck-list";
import type { CardArtMap } from "@/lib/sim/cards/printing-art";
import { DEFAULT_SEAT_COSMETICS, type SeatCosmetics } from "@/lib/cosmetics";
import {
  DEFAULT_RULES,
  applyIntent,
  createGame,
  hashState,
  hashValue,
  isIllegalIntentError,
  projectSpectatorState,
  projectState,
  resolveHandles,
  type ApplyResult,
  type CardDefinition,
  type CardDefinitionMap,
  type EngineRules,
  type GameConfigInput,
  type GameEvent,
  type GameState,
  type Intent,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import type {
  AltArtMap,
  HistoryView,
  MatchClocks,
  MatchCosmetics,
  MatchMode,
  MatchSnapshot,
  PresenceView,
  RematchView,
  RejectionCode,
  WireLogEntry,
} from "./protocol";
import {
  advanceKnownDefs,
  buildMatchSnapshot,
  buildSpectatorSnapshot,
  defaultClocks,
  defaultPresence,
  idleRematch,
  knownDefs,
  legalForSeat,
  resolveSeatAltArts,
  visibleAltArt,
  wireLogEntryFor,
  wireLogEntryForSpectator,
} from "./redact";

const DEDUPE_LIMIT = 512;

/** A persisted match failed to replay or its hashes drifted (`replay_drift`). */
export class ReplayDriftError extends Error {
  readonly code = "replay_drift" as const;

  constructor(message: string) {
    super(message);
    this.name = "ReplayDriftError";
  }
}

/** The persisted subset `MatchSession.fromPersisted` needs (see `MatchRecord`). */
export interface PersistedMatch {
  readonly id?: string;
  readonly config: GameConfigInput;
  readonly intents: readonly Intent[];
  /** Undone future intents (redo stack) persisted for practice rooms. */
  readonly undoneIntents?: readonly Intent[];
  readonly defsHash?: string | null;
  readonly finalHash?: string | null;
  readonly seq?: number;
  readonly status?: "playing" | "finished";
  readonly cosmetics?: MatchCosmetics;
  readonly cardArts?: Readonly<Record<Seat, CardArtMap>>;
}

export interface MatchSessionOptions {
  readonly config: GameConfigInput;
  readonly defs: CardDefinitionMap;
  readonly rules?: EngineRules;
  readonly decks?: Readonly<Partial<Record<Seat, DeckList>>>;
  readonly initialIntents?: readonly IntentInput[];
  /** Defaults to a deterministic id derived from the config. */
  readonly matchId?: string;
  /** Cosméticos por assento (#1019); default Archive Gold. */
  readonly cosmetics?: MatchCosmetics | Partial<Record<Seat, SeatCosmetics>>;
  /** Alt art validada por assento (#1019). */
  readonly cardArts?: Readonly<Partial<Record<Seat, CardArtMap>>>;
}

export interface FromConfigOptions {
  readonly rules?: EngineRules;
  readonly initialIntents?: readonly IntentInput[];
  readonly matchId?: string;
  readonly cosmetics?: MatchCosmetics | Partial<Record<Seat, SeatCosmetics>>;
  readonly cardArts?: Readonly<Partial<Record<Seat, CardArtMap>>>;
}

export interface IntentEnvelope {
  readonly intentId: string;
  readonly expectedSeq: number;
  readonly intent: IntentInput;
}

export interface HistoryEnvelope {
  readonly intentId: string;
  readonly expectedSeq: number;
}

export type HistoryEnvelopeResult =
  | {
      readonly ok: true;
      readonly seq: number;
      readonly duplicate: boolean;
    }
  | {
      readonly ok: false;
      readonly code: RejectionCode;
      readonly message: string;
      readonly seq: number;
    };

export type ApplyEnvelopeResult =
  | {
      readonly ok: true;
      readonly seq: number;
      /** Dedupe of `intentId`: the state did not advance and no events are new. */
      readonly duplicate: boolean;
      /** Internal server events; never serialize them directly. */
      readonly events: readonly GameEvent[];
      readonly entries: Readonly<Record<Seat, WireLogEntry>>;
    }
  | {
      readonly ok: false;
      readonly code: RejectionCode;
      readonly message: string;
      readonly seq: number;
    };

export interface SnapshotContext {
  readonly clocks?: MatchClocks;
  readonly presence?: PresenceView;
  readonly rematch?: RematchView;
  /** Practice room flag (Undo/Redo available); default false. */
  readonly practice?: boolean;
  /** Matchmaking mode shown in snapshots; default casual. */
  readonly mode?: MatchMode;
}

/** Redacted pieces of an incremental `state` frame for one seat. */
export interface StateDelta {
  readonly matchId: string;
  readonly seq: number;
  readonly view: GameState;
  readonly legal: readonly IntentInput[];
  readonly defs: CardDefinitionMap;
  readonly defsAdded: Readonly<Record<string, CardDefinition>>;
  readonly entry: WireLogEntry;
  readonly clocks: MatchClocks;
  readonly presence: PresenceView;
  readonly rematch: RematchView;
  readonly history: HistoryView;
  readonly cosmetics: MatchCosmetics;
  readonly altArt: AltArtMap;
}

/** Incremental pieces of one seat's `state` frame (no full log/history scan). */
export interface SeatStateFrame {
  readonly matchId: string;
  readonly seq: number;
  readonly view: GameState;
  readonly defs: CardDefinitionMap;
  readonly legal: readonly IntentInput[];
  readonly entry: WireLogEntry;
}

/** Incremental pieces of one spectator `state` frame (`legal: []`, no `seen`). */
export interface SpectatorStateFrame {
  readonly matchId: string;
  readonly seq: number;
  readonly view: GameState;
  readonly defs: CardDefinitionMap;
  readonly legal: readonly IntentInput[];
  readonly entry: WireLogEntry;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidEnvelope(value: unknown): value is { intentId: string; expectedSeq: number } {
  if (!isRecord(value)) return false;
  return (
    typeof value.intentId === "string" &&
    value.intentId.length > 0 &&
    typeof value.expectedSeq === "number" &&
    Number.isInteger(value.expectedSeq) &&
    value.expectedSeq >= 0
  );
}

interface SessionLogRecord {
  readonly intent: Intent;
  readonly entries: Readonly<Record<Seat, WireLogEntry>>;
  readonly spectator: WireLogEntry;
  readonly revealsBattlefields: boolean;
}

export class MatchSession {
  readonly matchId: string;
  readonly config: GameConfigInput;
  readonly defs: CardDefinitionMap;
  readonly decks: Readonly<Partial<Record<Seat, DeckList>>> | undefined;
  private readonly rules: EngineRules;
  private currentState: GameState;
  private readonly history: SessionLogRecord[] = [];
  private appliedCount = 0;
  private wireSeq = 0;
  private readonly baselineCount: number;
  private readonly seatAltArts: Partial<Record<Seat, Readonly<Record<string, string>>>>;
  private readonly seatCosmetics: MatchCosmetics;
  private readonly logBySeat: Record<Seat, WireLogEntry[]> = { p1: [], p2: [] };
  private readonly spectatorLog: WireLogEntry[] = [];
  private readonly intentLog: Intent[] = [];
  private readonly seenBySeat: Record<Seat, Record<string, string>> = { p1: {}, p2: {} };
  private readonly appliedIntents = new Map<string, Readonly<Record<Seat, WireLogEntry>>>();
  private readonly historyRequests = new Set<string>();
  private lastEntries: Readonly<Record<Seat, WireLogEntry>> | null = null;
  private legalCacheState: GameState | null = null;
  private legalCache: Partial<Record<Seat, readonly IntentInput[]>> = {};

  private constructor(options: MatchSessionOptions) {
    this.matchId = options.matchId ?? `match-${hashValue(options.config)}`;
    this.config = options.config;
    this.defs = options.defs;
    this.rules = options.rules ?? DEFAULT_RULES;
    this.decks = options.decks;
    this.seatAltArts = resolveSeatAltArts(options.cardArts);
    this.seatCosmetics = {
      p1: { ...(options.cosmetics?.p1 ?? DEFAULT_SEAT_COSMETICS) },
      p2: { ...(options.cosmetics?.p2 ?? DEFAULT_SEAT_COSMETICS) },
    };
    this.currentState = createGame(this.config, this.defs, this.rules);
    for (const intent of options.initialIntents ?? []) {
      const before = this.currentState;
      const result = applyIntent(before, intent, this.defs, this.rules);
      const record = this.logRecord(before, result);
      this.history.push(record);
      this.appliedCount += 1;
      this.currentState = result.state;
      this.pushAppliedLog(record);
    }
    this.baselineCount = this.appliedCount;
    this.wireSeq = this.currentState.seq;
  }

  /** Redacted log record of one applied intent (cached in the shared history). */
  private logRecord(before: GameState, result: ApplyResult): SessionLogRecord {
    const p1 = wireLogEntryFor(before, result, "p1");
    const p2 = wireLogEntryFor(before, result, "p2");
    return {
      intent: result.intent,
      entries: { p1, p2 },
      spectator: wireLogEntryForSpectator(before, result),
      revealsBattlefields: result.events.some((event) => event.kind === "battlefieldsRevealed"),
    };
  }

  /** Adds one applied record to the incremental redaction caches. */
  private pushAppliedLog(record: SessionLogRecord): void {
    const { p1, p2 } = record.entries;
    this.logBySeat.p1.push(p1);
    this.logBySeat.p2.push(p2);
    this.spectatorLog.push(record.spectator);
    this.intentLog.push(record.intent);
    Object.assign(this.seenBySeat.p1, p1.seen);
    Object.assign(this.seenBySeat.p2, p2.seen);
    this.lastEntries = record.entries;
  }

  /** Rebuilds the applied log caches from the history prefix (Undo/Redo). */
  private rebuildAppliedLogs(): void {
    this.logBySeat.p1.length = 0;
    this.logBySeat.p2.length = 0;
    this.spectatorLog.length = 0;
    this.intentLog.length = 0;
    this.seenBySeat.p1 = {};
    this.seenBySeat.p2 = {};
    this.lastEntries = null;
    for (let index = 0; index < this.appliedCount; index += 1) {
      this.pushAppliedLog(this.history[index]!);
    }
  }

  /** Restores the persisted applied prefix and its undone future (redo stack). */
  private restoreHistory(
    appliedIntents: readonly Intent[],
    undoneIntents: readonly Intent[],
    storedSeq: number | undefined,
  ): void {
    for (const intent of appliedIntents) {
      const before = this.currentState;
      const result = applyIntent(before, intent, this.defs, this.rules);
      const record = this.logRecord(before, result);
      this.history.push(record);
      this.appliedCount += 1;
      this.currentState = result.state;
      this.pushAppliedLog(record);
    }
    this.wireSeq = storedSeq ?? this.currentState.seq;
    let cursor = this.currentState;
    for (const intent of undoneIntents) {
      const before = cursor;
      const result = applyIntent(before, intent, this.defs, this.rules);
      this.history.push(this.logRecord(before, result));
      cursor = result.state;
    }
  }

  static fromConfig(
    config: GameConfigInput,
    defs: CardDefinitionMap,
    decks?: Readonly<Partial<Record<Seat, DeckList>>>,
    options: FromConfigOptions = {},
  ): MatchSession {
    return new MatchSession({
      config,
      defs,
      decks,
      ...(options.rules === undefined ? {} : { rules: options.rules }),
      ...(options.initialIntents === undefined ? {} : { initialIntents: options.initialIntents }),
      ...(options.matchId === undefined ? {} : { matchId: options.matchId }),
      ...(options.cosmetics === undefined ? {} : { cosmetics: options.cosmetics }),
      ...(options.cardArts === undefined ? {} : { cardArts: options.cardArts }),
    });
  }

  /**
   * Rehydrate a stored match by replaying its canonical log, failing with
   * `ReplayDriftError` (`replay_drift`) if the definitions hash, seq, status
   * or final state hash do not match the replayed state. `undoneIntents` is
   * the redo stack restored on top of the applied log without changing state.
   */
  static fromPersisted(
    record: PersistedMatch,
    defs: CardDefinitionMap,
    options: {
      readonly rules?: EngineRules;
      readonly cosmetics?: MatchCosmetics;
      readonly cardArts?: Readonly<Partial<Record<Seat, CardArtMap>>>;
    } = {},
  ): MatchSession {
    try {
      return MatchSession.rebuild(record, defs, options);
    } catch (error) {
      // #1418: a match recorded while Move Destinations were asked as the effect
      // resolved replays only that way, and goes on that way until it ends. If
      // that does not rebuild it either, the first failure is the one reported.
      const rules = {
        ...(options.rules ?? DEFAULT_RULES),
        destinationsAtResolution: true as const,
      };
      try {
        return MatchSession.rebuild(record, defs, { ...options, rules });
      } catch {
        throw error;
      }
    }
  }

  private static rebuild(
    record: PersistedMatch,
    defs: CardDefinitionMap,
    options: {
      readonly rules?: EngineRules;
      readonly cosmetics?: MatchCosmetics;
      readonly cardArts?: Readonly<Partial<Record<Seat, CardArtMap>>>;
    } = {},
  ): MatchSession {
    const rules = options.rules ?? DEFAULT_RULES;
    if (
      record.defsHash !== undefined &&
      record.defsHash !== null &&
      hashValue(defs) !== record.defsHash
    ) {
      throw new ReplayDriftError("Stored match definitions do not match the definitions hash");
    }
    let session: MatchSession;
    try {
      const cosmetics = options.cosmetics ?? record.cosmetics;
      const cardArts = options.cardArts ?? record.cardArts;
      session = MatchSession.fromConfig(record.config, defs, undefined, {
        rules,
        ...(record.id === undefined ? {} : { matchId: record.id }),
        ...(cosmetics === undefined ? {} : { cosmetics }),
        ...(cardArts === undefined ? {} : { cardArts }),
      });
      session.restoreHistory(record.intents, record.undoneIntents ?? [], record.seq);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new ReplayDriftError(`Stored match could not be replayed: ${reason}`);
    }
    if (record.seq !== undefined) {
      const stateSeq = session.currentState.seq;
      const expected =
        record.undoneIntents === undefined
          ? record.seq === stateSeq
          : record.seq >= stateSeq && (record.seq - stateSeq) % 2 === 0;
      if (!expected) {
        throw new ReplayDriftError(
          `Stored match seq ${record.seq} does not match the replayed seq ${stateSeq}`,
        );
      }
    }
    if (record.status === "finished" && session.currentState.status.kind !== "finished") {
      throw new ReplayDriftError("Stored match is finished but the replayed match is not");
    }
    if (record.status === "playing" && session.currentState.status.kind === "finished") {
      throw new ReplayDriftError("Stored match is playing but the replayed match finished");
    }
    if (
      record.finalHash !== undefined &&
      record.finalHash !== null &&
      hashState(session.currentState) !== record.finalHash
    ) {
      throw new ReplayDriftError("Stored match hash does not match the replayed state");
    }
    return session;
  }

  get state(): GameState {
    return this.currentState;
  }

  /** Monotonic wire sequence (never reused across Undo/Redo; engine seq stays replayable). */
  get seq(): number {
    return this.wireSeq;
  }

  private reject(code: RejectionCode, message: string): ApplyEnvelopeResult {
    return { ok: false, code, message, seq: this.wireSeq };
  }

  /**
   * Apply one intent from the authenticated `seat`. Rejections leave the
   * state, seq and rng untouched. A repeated `intentId` returns
   * `{ ok: true, duplicate: true }` without advancing.
   */
  apply(seat: Seat, envelope: IntentEnvelope): ApplyEnvelopeResult {
    if (!isValidEnvelope(envelope)) {
      return this.reject("invalid_message", "Invalid intent envelope");
    }
    const { intentId, expectedSeq } = envelope;
    const duplicateEntries = this.appliedIntents.get(intentId);
    if (duplicateEntries !== undefined) {
      return {
        ok: true,
        seq: this.wireSeq,
        duplicate: true,
        events: [],
        entries: duplicateEntries,
      };
    }
    if (this.currentState.status.kind === "finished") {
      return this.reject("game_over", "The game is over");
    }
    if (expectedSeq !== this.wireSeq) {
      return this.reject(
        "stale_seq",
        `Expected seq ${expectedSeq}, but the game is at ${this.wireSeq}`,
      );
    }
    const rawIntent: unknown = envelope.intent;
    if (!isRecord(rawIntent)) {
      return this.reject("invalid_intent", "Invalid intent: expected an object");
    }
    const claimedSeat = rawIntent.seat;
    if (claimedSeat !== undefined && claimedSeat !== seat) {
      return this.reject(
        "seat_mismatch",
        `Intent seat ${String(claimedSeat)} does not match seat ${seat}`,
      );
    }
    // The envelope is the authority: the token's seat and the current engine
    // seq overwrite whatever the payload carried. The wire seq is validated
    // above against `wireSeq` so Undo/Redo can keep incrementing it while the
    // replayed engine state goes back.
    const bound = {
      ...rawIntent,
      seat,
      expectedSeq: this.currentState.seq,
    } as unknown as IntentInput;
    let resolved: IntentInput;
    try {
      resolved = resolveHandles(this.currentState, seat, bound);
    } catch (error) {
      if (isIllegalIntentError(error)) return this.reject(error.code, error.message);
      throw error;
    }
    let result: ApplyResult;
    try {
      result = applyIntent(this.currentState, resolved, this.defs, this.rules);
    } catch (error) {
      if (isIllegalIntentError(error)) return this.reject(error.code, error.message);
      throw error;
    }
    const before = this.currentState;
    const record = this.logRecord(before, result);
    // A new intent drops the redo branch.
    if (this.appliedCount < this.history.length) this.history.length = this.appliedCount;
    this.history.push(record);
    this.appliedCount += 1;
    this.currentState = result.state;
    this.wireSeq += 1;
    this.pushAppliedLog(record);
    this.lastEntries = record.entries;
    this.appliedIntents.set(intentId, record.entries);
    if (this.appliedIntents.size > DEDUPE_LIMIT) {
      const oldest = this.appliedIntents.keys().next().value;
      if (oldest !== undefined) this.appliedIntents.delete(oldest);
    }
    return {
      ok: true,
      seq: this.wireSeq,
      duplicate: false,
      events: result.events,
      entries: record.entries,
    };
  }

  private rejectHistory(code: RejectionCode, message: string): HistoryEnvelopeResult {
    return { ok: false, code, message, seq: this.wireSeq };
  }

  /**
   * The locked prefix of the shared history: the scenario baseline and the
   * battlefield reveal (undoing across it would let a seat re-pick after
   * seeing the opponent's secret battlefield).
   */
  private undoFloor(): number {
    let floor = this.baselineCount;
    for (let index = 0; index < this.history.length; index += 1) {
      if (this.history[index]!.revealsBattlefields) floor = Math.max(floor, index + 1);
    }
    return floor;
  }

  /** Undo/Redo availability and timeline position (locked prefix excluded). */
  historyView(): HistoryView {
    const floor = this.undoFloor();
    const total = Math.max(0, this.history.length - floor);
    const position = Math.min(total, Math.max(0, this.appliedCount - floor));
    const active = this.currentState.status.kind !== "finished";
    return {
      canUndo: active && position > 0,
      canRedo: active && position < total,
      position,
      total,
    };
  }

  private moveHistory(kind: "undo" | "redo", envelope: HistoryEnvelope): HistoryEnvelopeResult {
    if (!isValidEnvelope(envelope)) {
      return this.rejectHistory("invalid_message", "Invalid history envelope");
    }
    if (this.historyRequests.has(envelope.intentId)) {
      return { ok: true, seq: this.wireSeq, duplicate: true };
    }
    if (this.currentState.status.kind === "finished") {
      return this.rejectHistory("not_allowed", "The match is over");
    }
    if (envelope.expectedSeq !== this.wireSeq) {
      return this.rejectHistory(
        "stale_seq",
        `Expected seq ${envelope.expectedSeq}, but the game is at ${this.wireSeq}`,
      );
    }
    const floor = this.undoFloor();
    if (kind === "undo") {
      if (this.appliedCount <= floor) {
        return this.rejectHistory("not_allowed", "There is nothing to undo");
      }
      const target = this.appliedCount - 1;
      let next = createGame(this.config, this.defs, this.rules);
      for (let index = 0; index < target; index += 1) {
        next = applyIntent(next, this.history[index]!.intent, this.defs, this.rules).state;
      }
      this.currentState = next;
      this.appliedCount = target;
    } else {
      if (this.appliedCount >= this.history.length) {
        return this.rejectHistory("not_allowed", "There is nothing to redo");
      }
      const record = this.history[this.appliedCount]!;
      this.currentState = applyIntent(
        this.currentState,
        record.intent,
        this.defs,
        this.rules,
      ).state;
      this.appliedCount += 1;
    }
    this.wireSeq += 1;
    this.rebuildAppliedLogs();
    this.historyRequests.add(envelope.intentId);
    if (this.historyRequests.size > DEDUPE_LIMIT) {
      const oldest = this.historyRequests.values().next().value;
      if (oldest !== undefined) this.historyRequests.delete(oldest);
    }
    return { ok: true, seq: this.wireSeq, duplicate: false };
  }

  /** Undo the last applied shared-history action (rf. practice semantics). */
  undo(envelope: HistoryEnvelope): HistoryEnvelopeResult {
    return this.moveHistory("undo", envelope);
  }

  /** Re-apply the last undone action. */
  redo(envelope: HistoryEnvelope): HistoryEnvelopeResult {
    return this.moveHistory("redo", envelope);
  }

  /** Cached strict legal intents of `seat` for the current state, redaction-checked. */
  legalFor(seat: Seat): readonly IntentInput[] {
    if (this.legalCacheState !== this.currentState) {
      this.legalCacheState = this.currentState;
      this.legalCache = {};
    }
    const cached = this.legalCache[seat];
    if (cached !== undefined) return cached;
    const legal = legalForSeat(this.currentState, seat, this.defs, this.rules);
    this.legalCache[seat] = legal;
    return legal;
  }

  /** Full redacted snapshot of the match for `seat`; clocks/presence default to empty. */
  snapshotFor(seat: Seat, context: SnapshotContext = {}): MatchSnapshot {
    const log = [...this.logBySeat[seat]];
    const view = projectState(this.currentState, seat);
    return buildMatchSnapshot({
      matchId: this.matchId,
      state: this.currentState,
      defs: this.defs,
      viewer: seat,
      legal: this.legalFor(seat),
      log,
      seq: this.wireSeq,
      practice: context.practice ?? false,
      history: this.historyView(),
      mode: context.mode ?? "casual",
      cosmetics: this.seatCosmetics,
      altArt: visibleAltArt(view, this.defs, this.seatAltArts),
      ...(context.clocks === undefined ? {} : { clocks: context.clocks }),
      ...(context.presence === undefined ? {} : { presence: context.presence }),
      ...(context.rematch === undefined ? {} : { rematch: context.rematch }),
    });
  }

  /**
   * Redacted pieces of an incremental `state` frame for `seat`: only the last
   * log entry and the definitions newly known since `previousDefs`, without
   * redacting or projecting the full log.
   */
  incrementalStateFor(
    seat: Seat,
    previousDefs: CardDefinitionMap = {},
    context: SnapshotContext = {},
  ): StateDelta {
    const view = projectState(this.currentState, seat);
    const entry = this.lastEntryFor(seat);
    const known = advanceKnownDefs(previousDefs, view, this.defs, entry.seen);
    return {
      matchId: this.matchId,
      seq: this.wireSeq,
      view,
      legal: this.legalFor(seat),
      defs: known.defs,
      defsAdded: known.defsAdded,
      entry,
      clocks: context.clocks ?? defaultClocks(),
      presence: context.presence ?? defaultPresence(),
      rematch: context.rematch ?? idleRematch(),
      history: this.historyView(),
      cosmetics: this.seatCosmetics,
      altArt: visibleAltArt(view, this.defs, this.seatAltArts),
    };
  }

  /**
   * Read-only watch snapshot for a spectator (#929): both hands and decks are
   * open to the spectator, no `legal` intents, log entries with empty `seen`,
   * defs of the cards visible in the open view.
   */
  snapshotForSpectator(context: SnapshotContext = {}): MatchSnapshot {
    const view = projectSpectatorState(this.currentState);
    return buildSpectatorSnapshot({
      matchId: this.matchId,
      state: this.currentState,
      defs: this.defs,
      log: [...this.spectatorLog],
      seq: this.wireSeq,
      practice: context.practice ?? false,
      history: this.historyView(),
      mode: context.mode ?? "casual",
      cosmetics: this.seatCosmetics,
      altArt: visibleAltArt(view, this.defs, this.seatAltArts),
      ...(context.clocks === undefined ? {} : { clocks: context.clocks }),
      ...(context.presence === undefined ? {} : { presence: context.presence }),
      ...(context.rematch === undefined ? {} : { rematch: context.rematch }),
    });
  }

  /** Cosméticos por assento do snapshot (enums fechados, fallback Archive Gold). */
  cosmetics(): MatchCosmetics {
    return this.seatCosmetics;
  }

  /** Alt art visível para o espectador open-hand (#929). */
  spectatorAltArt(): AltArtMap {
    return visibleAltArt(projectSpectatorState(this.currentState), this.defs, this.seatAltArts);
  }

  /**
   * Incremental `state` frame for one seat: projected view, known defs and
   * legal intents of the current state plus only the last log entry.
   */
  stateFrameFor(seat: Seat): SeatStateFrame {
    const view = projectState(this.currentState, seat);
    const entries = this.logBySeat[seat];
    const entry = entries[entries.length - 1];
    if (entry === undefined) throw new RangeError("No applied log entry for the current state");
    return {
      matchId: this.matchId,
      seq: this.wireSeq,
      view,
      defs: knownDefs(view, this.defs, this.seenBySeat[seat]),
      legal: this.legalFor(seat),
      entry,
    };
  }

  /** Incremental `state` frame for spectators (`legal: []`, no `seen`). */
  spectatorStateFrame(): SpectatorStateFrame {
    const view = projectSpectatorState(this.currentState);
    const entry = this.spectatorLog[this.spectatorLog.length - 1];
    if (entry === undefined) throw new RangeError("No applied log entry for the current state");
    return {
      matchId: this.matchId,
      seq: this.wireSeq,
      view,
      defs: knownDefs(view, this.defs, {}),
      legal: [],
      entry,
    };
  }

  /** One redacted log entry by its applied index (for incremental `state` messages). */
  entryFor(seat: Seat, logIndex: number): WireLogEntry {
    if (!Number.isInteger(logIndex) || logIndex < 0 || logIndex >= this.logBySeat[seat].length) {
      throw new RangeError(`Log entry ${logIndex} is out of range`);
    }
    return this.logBySeat[seat][logIndex]!;
  }

  /** Last applied canonical intent, or undefined before any intent was applied. */
  lastIntent(): Intent | undefined {
    return this.intentLog[this.intentLog.length - 1];
  }

  /** Redacted log entry of the last applied intent for `seat`. */
  lastEntryFor(seat: Seat): WireLogEntry {
    const cached = this.lastEntries?.[seat];
    if (cached !== undefined) return cached;
    return this.entryFor(seat, this.logBySeat[seat].length - 1);
  }

  /** Redacted log entry of the last applied intent for a spectator (`seen` empty). */
  lastEntryForSpectator(): WireLogEntry {
    return this.entryForSpectator(this.spectatorLog.length - 1);
  }

  /** One redacted log entry for a spectator (`seen` always empty). */
  entryForSpectator(logIndex: number): WireLogEntry {
    if (!Number.isInteger(logIndex) || logIndex < 0 || logIndex >= this.spectatorLog.length) {
      throw new RangeError(`Log entry ${logIndex} is out of range`);
    }
    return this.spectatorLog[logIndex]!;
  }

  /** Stable hash of the full server state (compare rehydrated replays). */
  stateHash(): string {
    return hashState(this.currentState);
  }

  /** The canonical applied intent log (config + this log replays the state). */
  reconstructIntents(): readonly Intent[] {
    return [...this.intentLog];
  }

  /** Undone future intents still available for Redo (persisted with the match). */
  undoneIntents(): readonly Intent[] {
    return this.history.slice(this.appliedCount).map((record) => record.intent);
  }

  /** The last applied canonical intent without copying the whole log. */
  lastAppliedIntent(): Intent | undefined {
    return this.intentLog[this.intentLog.length - 1];
  }
}
