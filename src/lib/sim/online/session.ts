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
  MatchClocks,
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
  readonly defsHash?: string | null;
  readonly finalHash?: string | null;
  readonly seq?: number;
  readonly status?: "playing" | "finished";
}

export interface MatchSessionOptions {
  readonly config: GameConfigInput;
  readonly defs: CardDefinitionMap;
  readonly rules?: EngineRules;
  readonly decks?: Readonly<Partial<Record<Seat, DeckList>>>;
  readonly initialIntents?: readonly IntentInput[];
  /** Defaults to a deterministic id derived from the config. */
  readonly matchId?: string;
}

export interface FromConfigOptions {
  readonly rules?: EngineRules;
  readonly initialIntents?: readonly IntentInput[];
  readonly matchId?: string;
}

export interface IntentEnvelope {
  readonly intentId: string;
  readonly expectedSeq: number;
  readonly intent: IntentInput;
}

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

function isValidEnvelope(value: unknown): value is IntentEnvelope {
  if (!isRecord(value)) return false;
  return (
    typeof value.intentId === "string" &&
    value.intentId.length > 0 &&
    typeof value.expectedSeq === "number" &&
    Number.isInteger(value.expectedSeq) &&
    value.expectedSeq >= 0
  );
}

export class MatchSession {
  readonly matchId: string;
  readonly config: GameConfigInput;
  readonly defs: CardDefinitionMap;
  readonly decks: Readonly<Partial<Record<Seat, DeckList>>> | undefined;
  private readonly rules: EngineRules;
  private currentState: GameState;
  private readonly logBySeat: Record<Seat, WireLogEntry[]> = { p1: [], p2: [] };
  private readonly spectatorLog: WireLogEntry[] = [];
  private readonly intentLog: Intent[] = [];
  private readonly seenBySeat: Record<Seat, Record<string, string>> = { p1: {}, p2: {} };
  private readonly appliedIntents = new Map<string, Readonly<Record<Seat, WireLogEntry>>>();
  private lastEntries: Readonly<Record<Seat, WireLogEntry>> | null = null;
  private legalCacheState: GameState | null = null;
  private legalCache: Partial<Record<Seat, readonly IntentInput[]>> = {};

  private constructor(options: MatchSessionOptions) {
    this.matchId = options.matchId ?? `match-${hashValue(options.config)}`;
    this.config = options.config;
    this.defs = options.defs;
    this.rules = options.rules ?? DEFAULT_RULES;
    this.decks = options.decks;
    this.currentState = createGame(this.config, this.defs, this.rules);
    for (const intent of options.initialIntents ?? []) {
      const before = this.currentState;
      const result = applyIntent(before, intent, this.defs, this.rules);
      this.recordApplied(before, result);
      this.currentState = result.state;
    }
  }

  /**
   * Keeps the redacted log entries (never the full per-step `GameState`s) and
   * the canonical intent log. Every subsequent incremental `state` frame reads
   * only the current state plus these entries, so its cost does not grow with
   * the match length.
   */
  private recordApplied(
    before: GameState,
    result: ApplyResult,
  ): Readonly<Record<Seat, WireLogEntry>> {
    const p1 = wireLogEntryFor(before, result, "p1");
    const p2 = wireLogEntryFor(before, result, "p2");
    this.logBySeat.p1.push(p1);
    this.logBySeat.p2.push(p2);
    this.spectatorLog.push(wireLogEntryForSpectator(before, result));
    this.intentLog.push(result.intent);
    Object.assign(this.seenBySeat.p1, p1.seen);
    Object.assign(this.seenBySeat.p2, p2.seen);
    this.lastEntries = { p1, p2 };
    return { p1, p2 };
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
    });
  }

  /**
   * Rehydrate a stored match by replaying its canonical log, failing with
   * `ReplayDriftError` (`replay_drift`) if the definitions hash, seq, status
   * or final state hash do not match the replayed state.
   */
  static fromPersisted(
    record: PersistedMatch,
    defs: CardDefinitionMap,
    options: { readonly rules?: EngineRules } = {},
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
      session = MatchSession.fromConfig(record.config, defs, undefined, {
        rules,
        initialIntents: record.intents,
        ...(record.id === undefined ? {} : { matchId: record.id }),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new ReplayDriftError(`Stored match could not be replayed: ${reason}`);
    }
    if (record.seq !== undefined && record.seq !== session.currentState.seq) {
      throw new ReplayDriftError(
        `Stored match seq ${record.seq} does not match the replayed seq ${session.currentState.seq}`,
      );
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

  private reject(code: RejectionCode, message: string): ApplyEnvelopeResult {
    return { ok: false, code, message, seq: this.currentState.seq };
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
        seq: this.currentState.seq,
        duplicate: true,
        events: [],
        entries: duplicateEntries,
      };
    }
    if (this.currentState.status.kind === "finished") {
      return this.reject("game_over", "The game is over");
    }
    if (expectedSeq !== this.currentState.seq) {
      return this.reject(
        "stale_seq",
        `Expected seq ${expectedSeq}, but the game is at ${this.currentState.seq}`,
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
    // The envelope is the authority: the token's seat and the envelope's
    // expectedSeq overwrite whatever the payload carried.
    const bound = { ...rawIntent, seat, expectedSeq } as unknown as IntentInput;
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
    this.currentState = result.state;
    const entries = this.recordApplied(before, result);
    this.appliedIntents.set(intentId, entries);
    if (this.appliedIntents.size > DEDUPE_LIMIT) {
      const oldest = this.appliedIntents.keys().next().value;
      if (oldest !== undefined) this.appliedIntents.delete(oldest);
    }
    return {
      ok: true,
      seq: result.state.seq,
      duplicate: false,
      events: result.events,
      entries,
    };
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
    return buildMatchSnapshot({
      matchId: this.matchId,
      state: this.currentState,
      defs: this.defs,
      viewer: seat,
      legal: this.legalFor(seat),
      log,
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
      seq: this.currentState.seq,
      view,
      legal: this.legalFor(seat),
      defs: known.defs,
      defsAdded: known.defsAdded,
      entry,
      clocks: context.clocks ?? defaultClocks(),
      presence: context.presence ?? defaultPresence(),
      rematch: context.rematch ?? idleRematch(),
    };
  }

  /**
   * Read-only watch snapshot for a spectator (#929): both hands and decks are
   * open to the spectator, no `legal` intents, log entries with empty `seen`,
   * defs of the cards visible in the open view.
   */
  snapshotForSpectator(context: SnapshotContext = {}): MatchSnapshot {
    return buildSpectatorSnapshot({
      matchId: this.matchId,
      state: this.currentState,
      defs: this.defs,
      log: [...this.spectatorLog],
      ...(context.clocks === undefined ? {} : { clocks: context.clocks }),
      ...(context.presence === undefined ? {} : { presence: context.presence }),
      ...(context.rematch === undefined ? {} : { rematch: context.rematch }),
    });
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
      seq: this.currentState.seq,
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
      seq: this.currentState.seq,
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

  /** The last applied canonical intent without copying the whole log. */
  lastAppliedIntent(): Intent | undefined {
    return this.intentLog[this.intentLog.length - 1];
  }
}
