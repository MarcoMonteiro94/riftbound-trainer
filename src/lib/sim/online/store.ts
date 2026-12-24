/**
 * Port de persistência do online (F7 D5, seção 5.3 de docs/online-architecture.md)
 * e o `MemoryOnlineStore` local (fallback sem banco).
 *
 * O store só avança o log de intents quando o `seq` persistido é o
 * `expectedSeq` (guarda atômica); a implementação Postgres chega na I3.
 */

import type { DeckList } from "@/lib/sim/cards/deck-list";
import type { FrozenReplay } from "../replay/frozen";
import type { MatchReplay } from "@/lib/sim/replay/format";
import {
  canonicalJson,
  type GameConfigInput,
  type GameEndReason,
  type Intent,
  type Seat,
} from "@/lib/sim/engine";
import type { CardArtMap } from "@/lib/sim/cards";
import type { SeatCosmetics } from "@/lib/cosmetics";
import type { DeckMeta } from "./decks";
import { isOpenSeries, type RoomSeries } from "./series";
import {
  validateMatchHistoryInput,
  type MatchHistoryFilter,
  type MatchHistoryInput,
  type MatchHistoryRecord,
  type MatchHistorySummary,
} from "./history";
import {
  validateMatchHistoryDetailsInput,
  type MatchHistoryDetailsInput,
  type MatchHistoryDetailsRecord,
} from "./history-details";
import type { LegendResult, PersonaMatchSample, PersonaVersionRecord } from "./persona-versions";
import type { MatchCosmetics, MatchMode } from "./protocol";
import {
  applyRankedOutcome,
  compareRankedProfiles,
  freshRankedProfile,
  seasonFor,
  type RankedMatchFilter,
  type RankedMatchInput,
  type RankedMatchRecord,
  type RankedMatchResult,
  type RankedProfile,
} from "./ranked";

export const DEFAULT_ROOM_TTL_MS = 24 * 60 * 60 * 1000;

/** Short TTL after a match finishes: enough to vote rematch or resume by token. */
export const DEFAULT_FINISHED_ROOM_TTL_MS = 30_000;

/**
 * Short TTL for a playing room abandoned by `leave` or WS drop (token resume
 * still works inside it). Lobby rooms keep the active TTL until an explicit
 * host `leave` closes them (#1175).
 */
export const DEFAULT_ABANDONED_ROOM_TTL_MS = 30_000;

/** How often the manager sweeps expired rooms (short TTLs need a tighter loop). */
export const DEFAULT_SWEEP_INTERVAL_MS = 10_000;

/** Snapshot do deck escolhido no lobby por assento; sobrevive à reidratação da sala. */
export interface RoomDeckSnapshot {
  readonly list: DeckList;
  readonly meta: DeckMeta;
  readonly cosmetics: SeatCosmetics;
  readonly cardArts: CardArtMap;
}

export interface RoomRecord {
  readonly id: string;
  readonly code: string;
  readonly hostSeat: Seat;
  readonly seats: Partial<
    Record<
      Seat,
      {
        readonly name: string;
        readonly tokenHash: string;
        readonly accountId?: string;
        /**
         * Internal persona marker (#1315): stored only inside the persisted
         * seat JSON, never sent in RoomView/SeatView/presence or public APIs.
         * A seat with `personaId` is a simulated online player.
         */
        readonly personaId?: string;
        /**
         * Versão, pesos e erro com que a persona começou a partida atual
         * (#1318); lido no início de cada partida, nunca vai para views.
         */
        readonly personaProfile?: {
          readonly version: number;
          readonly weights: Readonly<Record<string, number>>;
          readonly errorRate: number;
        };
      }
    >
  >;
  /** Practice room: both seats may Undo/Redo moves from the shared history. */
  readonly practice: boolean;
  /** Matchmaking mode of the room (default casual; private rooms are casual). */
  readonly mode: MatchMode;
  /** Decks escolhidos no lobby por assento (#1119); ausente em salas antigas. */
  readonly seatDecks?: Partial<Record<Seat, RoomDeckSnapshot>>;
  /** Best of 3 (#1487); absent for a single game. */
  readonly series?: RoomSeries;
  readonly currentMatchId: string | null;
  readonly rematchVotes: readonly Seat[];
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly expiresAt: number;
}

export interface MatchRecord {
  readonly id: string;
  readonly roomId: string;
  readonly rematchOf: string | null;
  readonly config: GameConfigInput;
  readonly deckLists: Readonly<Record<Seat, DeckList>>;
  /** Cosméticos por assento e alt art do deck (#1019); ausentes em partidas antigas. */
  readonly cosmetics?: MatchCosmetics;
  readonly cardArts?: Readonly<Record<Seat, CardArtMap>>;
  /** Snapshot do deck por assento no início (#1046); ausente em partidas antigas. */
  readonly deckMeta?: Readonly<Record<Seat, DeckMeta>>;
  readonly defsHash: string;
  readonly intents: readonly Intent[];
  /** Undone future intents still available for Redo (practice rooms). */
  readonly undoneIntents: readonly Intent[];
  readonly seq: number;
  readonly status: "playing" | "finished";
  readonly result: { readonly winner: Seat; readonly reason: GameEndReason } | null;
  readonly finalHash: string | null;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface MatchProgress {
  readonly status: "playing" | "finished";
  readonly result: { readonly winner: Seat; readonly reason: GameEndReason } | null;
  readonly finalHash: string | null;
}

export type NewMatchRecord = Omit<
  MatchRecord,
  "seq" | "intents" | "undoneIntents" | "status" | "result" | "finalHash" | "updatedAt"
>;

/** A finished game's place in its best of 3 (#1487). */
export interface SeriesGameLink {
  readonly matchId: string;
  readonly seriesId: string;
  readonly game: number;
}

export type NewRoomRecord = Omit<
  RoomRecord,
  | "id"
  | "practice"
  | "mode"
  | "currentMatchId"
  | "rematchVotes"
  | "createdAt"
  | "updatedAt"
  | "expiresAt"
> & { readonly practice?: boolean; readonly mode?: MatchMode };

/** Progress of a history move (Undo/Redo): replaces the applied log and redo stack. */
export interface HistoryProgress extends MatchProgress {
  readonly seq: number;
  readonly intents: readonly Intent[];
  readonly undoneIntents: readonly Intent[];
}

export interface OnlineStore {
  createRoom(room: NewRoomRecord): Promise<RoomRecord>;
  findRoomByCode(code: string): Promise<RoomRecord | null>;
  updateRoom(room: RoomRecord): Promise<void>;
  createMatch(match: NewMatchRecord): Promise<MatchRecord>;
  getMatch(id: string): Promise<MatchRecord | null>;
  /** Advance the log atomically; false if the persisted seq is not `expectedSeq`. */
  appendIntent(
    matchId: string,
    expectedSeq: number,
    intent: Intent,
    progress: MatchProgress & { readonly seq: number },
  ): Promise<boolean>;
  /** Replace the applied log and redo stack (Undo/Redo), guarded by `seq`. */
  replaceHistory(matchId: string, expectedSeq: number, progress: HistoryProgress): Promise<boolean>;
  /** Own/season Ranked profile row, or null before the first finished match. */
  getRankedProfile(accountId: string, season: string): Promise<RankedProfile | null>;
  /** Applies one ranked match once (idempotent by matchId) and returns both profiles. */
  recordRankedMatch(input: RankedMatchInput): Promise<RankedMatchResult>;
  /** One finished ranked match record by id (rehydration of the result screen). */
  getRankedMatch(matchId: string): Promise<RankedMatchRecord | null>;
  /** Season leaderboard (rating desc, games desc, account id asc). */
  listRankedLeaderboard(season: string, limit?: number): Promise<RankedProfile[]>;
  /** Ranked match history filtered by season/account (newest first). */
  listRankedMatches(filter?: RankedMatchFilter): Promise<RankedMatchRecord[]>;
  /** Persists one finished match once (idempotent by matchId); returns the stored row. */
  recordMatchHistory(input: MatchHistoryInput): Promise<MatchHistoryRecord>;
  /** Persists the per-match details once (idempotent by matchId); the base row must exist. */
  recordMatchHistoryDetails(input: MatchHistoryDetailsInput): Promise<MatchHistoryDetailsRecord>;
  /** Internal per-match details, or null for old matches without them. */
  getMatchHistoryDetails(matchId: string): Promise<MatchHistoryDetailsRecord | null>;
  /** Match history newest first, optionally filtered by account/mode/season. */
  listMatchHistory(filter?: MatchHistoryFilter): Promise<MatchHistoryRecord[]>;
  getMatchHistory(matchId: string): Promise<MatchHistoryRecord | null>;
  /**
   * Guarda o replay de uma partida do histórico (#1364), uma vez por
   * `matchId`. `false` sem a migration 0018. Sem o método, não há replay.
   */
  recordMatchReplay?(matchId: string, replay: MatchReplay): Promise<boolean>;
  /** Liga um jogo à sua série (#1487); `false` sem a migration 0024. */
  recordSeriesGame?(link: SeriesGameLink): Promise<boolean>;
  /**
   * Expired rooms whose best of 3 is still open (#1487), so it can be closed
   * before `sweep` drops it. `findRoomByCode` refuses them but keeps them.
   */
  listExpiredSeriesRooms?(now: number): Promise<RoomRecord[]>;
  /** Os passos prontos de um replay já gravado (#1440); `false` sem a coluna. */
  recordReplaySteps?(matchId: string, frozen: FrozenReplay): Promise<boolean>;
  /** Totals (and account W/L when filtered by account) for the matching matches. */
  getMatchHistorySummary(filter?: MatchHistoryFilter): Promise<MatchHistorySummary>;
  /**
   * Rooms whose current match is still playing and whose room has not expired
   * (#1317). Used after a server restart to resume persona x persona tables.
   */
  listPlayingRooms?(): Promise<RoomRecord[]>;
  /**
   * True when the database has migration 0016 (`personas` table). Without it
   * persona x persona tables and Ranked persona matches stay off (#1317); the
   * human queue keeps working. Optional stores default to ready.
   */
  personaSchemaReady?(): Promise<boolean>;
  /**
   * Nick atual de cada persona, por id (#1467). `null` sem a tabela. Sem nick
   * a persona não joga: o id nunca vale como nome.
   */
  listPersonaNicks?(): Promise<Readonly<Record<string, string>> | null>;
  /**
   * Versões gravadas de uma persona, da mais antiga à atual (#1318). `null`
   * sem a migration 0017: o servidor segue com o catálogo e não troca de deck.
   */
  listPersonaVersions?(personaId: string): Promise<PersonaVersionRecord[] | null>;
  /**
   * Grava uma versão nova. `false` quando a migration 0017 não existe ou o
   * número de versão já foi usado (outro processo gravou antes).
   */
  appendPersonaVersion?(record: PersonaVersionRecord): Promise<boolean>;
  /** Últimas partidas terminadas da persona, da mais nova à mais antiga (#1318). */
  personaRecentMatches?(personaId: string, limit: number): Promise<PersonaMatchSample[]>;
  /** Vitórias por Legend na temporada, sem espelhos (#1318), de `since` em diante. */
  legendResults?(season: string, since?: number): Promise<LegendResult[]>;
  /**
   * Deck da última versão gravada de cada persona, por id, numa leitura só
   * (#1479); quem não tem versão fica fora. `null` sem a migration 0017.
   */
  latestPersonaDecks?(): Promise<Readonly<Record<string, string>> | null>;
  /** Deletes expired rooms (their matches in cascade); returns how many rooms went. */
  sweep?(now: number): Promise<number>;
  /** Liveness probe for `/readyz` (Postgres runs `select 1`); absent means memory store. */
  ping?(): Promise<void>;
  close?(): Promise<void>;
}

export interface MemoryOnlineStoreOptions {
  /** Nicks das personas; sem eles nenhuma persona joga. */
  readonly personaNicks?: Readonly<Record<string, string>>;
  /** Clock for timestamps/TTL (default `Date.now`). */
  readonly now?: () => number;
  /** Id generator for new rooms/matches (default `crypto.randomUUID`). */
  readonly newId?: () => string;
  /** Room TTL in milliseconds (default 24 h). */
  readonly roomTtlMs?: number;
}

function defaultNewId(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  fallbackId += 1;
  return `id-${fallbackId.toString(36)}`;
}

let fallbackId = 0;

/**
 * In-memory `OnlineStore`: the local/test fallback and the reference for the
 * seq guard. All mutations happen synchronously inside each async method, so
 * a `seq` is checked and advanced atomically in the event loop.
 */
export class MemoryOnlineStore implements OnlineStore {
  private readonly rooms = new Map<string, RoomRecord>();
  private readonly roomsByCode = new Map<string, string>();
  private readonly matches = new Map<string, MatchRecord>();
  private readonly rankedProfiles = new Map<string, RankedProfile>();
  private readonly rankedMatches = new Map<string, RankedMatchRecord>();
  private readonly matchHistory = new Map<string, MatchHistoryRecord>();
  private readonly matchHistoryDetails = new Map<string, MatchHistoryDetailsRecord>();
  private readonly seriesGames = new Map<string, SeriesGameLink>();
  private readonly personaVersions = new Map<string, PersonaVersionRecord[]>();
  private readonly now: () => number;
  private readonly newId: () => string;
  private readonly roomTtlMs: number;
  private readonly personaNicks: Readonly<Record<string, string>> | null;

  constructor(options: MemoryOnlineStoreOptions = {}) {
    this.personaNicks = options.personaNicks ?? null;
    this.now = options.now ?? (() => Date.now());
    this.newId = options.newId ?? defaultNewId;
    this.roomTtlMs = options.roomTtlMs ?? DEFAULT_ROOM_TTL_MS;
  }

  async createRoom(room: NewRoomRecord): Promise<RoomRecord> {
    if (this.roomsByCode.has(room.code)) {
      throw new Error(`Room code ${room.code} already exists`);
    }
    const now = this.now();
    const record: RoomRecord = {
      ...room,
      id: this.newId(),
      practice: room.practice ?? false,
      mode: room.mode ?? "casual",
      currentMatchId: null,
      rematchVotes: [],
      createdAt: now,
      updatedAt: now,
      expiresAt: now + this.roomTtlMs,
    };
    this.rooms.set(record.id, record);
    this.roomsByCode.set(record.code, record.id);
    return record;
  }

  async findRoomByCode(code: string): Promise<RoomRecord | null> {
    const id = this.roomsByCode.get(code);
    if (id === undefined) return null;
    const room = this.rooms.get(id);
    if (room === undefined) {
      this.roomsByCode.delete(code);
      return null;
    }
    if (room.expiresAt <= this.now()) {
      // An open series waits for the sweep to close it.
      if (!isOpenSeries(room.series)) this.deleteRoom(room);
      return null;
    }
    return room;
  }

  async updateRoom(room: RoomRecord): Promise<void> {
    const previous = this.rooms.get(room.id);
    if (previous === undefined) throw new Error(`Room ${room.id} not found`);
    if (previous.code !== room.code) {
      if (this.roomsByCode.has(room.code)) {
        throw new Error(`Room code ${room.code} already exists`);
      }
      this.roomsByCode.delete(previous.code);
      this.roomsByCode.set(room.code, room.id);
    }
    this.rooms.set(room.id, { ...room, updatedAt: this.now() });
  }

  async createMatch(match: NewMatchRecord): Promise<MatchRecord> {
    if (this.matches.has(match.id)) {
      throw new Error(`Match ${match.id} already exists`);
    }
    const record: MatchRecord = {
      ...match,
      seq: 0,
      intents: [],
      undoneIntents: [],
      status: "playing",
      result: null,
      finalHash: null,
      updatedAt: this.now(),
    };
    this.matches.set(record.id, record);
    return record;
  }

  async getMatch(id: string): Promise<MatchRecord | null> {
    return this.matches.get(id) ?? null;
  }

  async appendIntent(
    matchId: string,
    expectedSeq: number,
    intent: Intent,
    progress: MatchProgress & { readonly seq: number },
  ): Promise<boolean> {
    const match = this.matches.get(matchId);
    if (match === undefined) return false;
    if (match.seq !== expectedSeq) {
      const last = match.intents.at(-1);
      return (
        match.seq === progress.seq &&
        last !== undefined &&
        canonicalJson(last) === canonicalJson(intent)
      );
    }
    this.matches.set(matchId, {
      ...match,
      intents: [...match.intents, intent],
      undoneIntents: [],
      seq: progress.seq,
      status: progress.status,
      result: progress.result,
      finalHash: progress.finalHash,
      updatedAt: this.now(),
    });
    return true;
  }

  async replaceHistory(
    matchId: string,
    expectedSeq: number,
    progress: HistoryProgress,
  ): Promise<boolean> {
    const match = this.matches.get(matchId);
    if (match === undefined || match.seq !== expectedSeq) return false;
    this.matches.set(matchId, {
      ...match,
      intents: [...progress.intents],
      undoneIntents: [...progress.undoneIntents],
      seq: progress.seq,
      status: progress.status,
      result: progress.result,
      finalHash: progress.finalHash,
      updatedAt: this.now(),
    });
    return true;
  }

  async getRankedProfile(accountId: string, season: string): Promise<RankedProfile | null> {
    return this.rankedProfiles.get(`${accountId}\u0000${season}`) ?? null;
  }

  async recordRankedMatch(input: RankedMatchInput): Promise<RankedMatchResult> {
    if (input.accountP1 === input.accountP2) {
      throw new Error("Ranked match needs two different accounts");
    }
    const season = seasonFor(input.now);
    const existing = this.rankedMatches.get(input.matchId);
    if (existing !== undefined) {
      return {
        applied: false,
        match: existing,
        p1:
          this.rankedProfiles.get(`${existing.accountP1}\u0000${existing.season}`) ??
          freshRankedProfile(existing.accountP1, existing.season),
        p2:
          this.rankedProfiles.get(`${existing.accountP2}\u0000${existing.season}`) ??
          freshRankedProfile(existing.accountP2, existing.season),
      };
    }
    const p1Before =
      this.rankedProfiles.get(`${input.accountP1}\u0000${season}`) ??
      freshRankedProfile(input.accountP1, season);
    const p2Before =
      this.rankedProfiles.get(`${input.accountP2}\u0000${season}`) ??
      freshRankedProfile(input.accountP2, season);
    const { p1, p2 } = applyRankedOutcome(p1Before, p2Before, input.winnerSeat);
    this.rankedProfiles.set(`${p1.accountId}\u0000${p1.season}`, p1);
    this.rankedProfiles.set(`${p2.accountId}\u0000${p2.season}`, p2);
    const match: RankedMatchRecord = {
      matchId: input.matchId,
      season,
      accountP1: input.accountP1,
      accountP2: input.accountP2,
      winnerSeat: input.winnerSeat,
      winnerAccountId: input.winnerSeat === "p1" ? input.accountP1 : input.accountP2,
      reason: input.reason,
      p1RatingBefore: p1Before.rating,
      p1RatingAfter: p1.rating,
      p2RatingBefore: p2Before.rating,
      p2RatingAfter: p2.rating,
      createdAt: input.now,
    };
    this.rankedMatches.set(match.matchId, match);
    return { applied: true, match, p1, p2 };
  }

  async getRankedMatch(matchId: string): Promise<RankedMatchRecord | null> {
    return this.rankedMatches.get(matchId) ?? null;
  }

  async listRankedLeaderboard(season: string, limit = 100): Promise<RankedProfile[]> {
    const max = Number.isFinite(limit) ? Math.max(0, Math.trunc(limit)) : 100;
    return [...this.rankedProfiles.values()]
      .filter((profile) => profile.season === season)
      .sort(compareRankedProfiles)
      .slice(0, max);
  }

  async listRankedMatches(filter: RankedMatchFilter = {}): Promise<RankedMatchRecord[]> {
    const max = Number.isFinite(filter.limit) ? Math.max(0, Math.trunc(filter.limit ?? 100)) : 100;
    return [...this.rankedMatches.values()]
      .filter(
        (match) =>
          (filter.season === undefined || match.season === filter.season) &&
          (filter.accountId === undefined ||
            match.accountP1 === filter.accountId ||
            match.accountP2 === filter.accountId),
      )
      .sort((a, b) => {
        if (a.createdAt !== b.createdAt) return b.createdAt - a.createdAt;
        return a.matchId < b.matchId ? -1 : a.matchId > b.matchId ? 1 : 0;
      })
      .slice(0, max);
  }

  async listPlayingRooms(): Promise<RoomRecord[]> {
    const now = this.now();
    const playing: RoomRecord[] = [];
    for (const room of this.rooms.values()) {
      if (room.currentMatchId === null) continue;
      if (room.expiresAt <= now) continue;
      if (this.matches.get(room.currentMatchId)?.status !== "playing") continue;
      playing.push(room);
    }
    return playing;
  }

  async personaSchemaReady(): Promise<boolean> {
    return true;
  }

  async listPersonaNicks(): Promise<Readonly<Record<string, string>> | null> {
    return this.personaNicks;
  }

  async listPersonaVersions(personaId: string): Promise<PersonaVersionRecord[]> {
    return [...(this.personaVersions.get(personaId) ?? [])];
  }

  async latestPersonaDecks(): Promise<Readonly<Record<string, string>> | null> {
    return Object.fromEntries(
      [...this.personaVersions].map(([id, versions]) => [id, versions.at(-1)!.deckId]),
    );
  }

  async appendPersonaVersion(record: PersonaVersionRecord): Promise<boolean> {
    const list = this.personaVersions.get(record.personaId) ?? [];
    if (list.some((entry) => entry.version === record.version)) return false;
    this.personaVersions.set(
      record.personaId,
      [...list, { ...record, weights: { ...record.weights } }].sort(
        (a, b) => a.version - b.version,
      ),
    );
    return true;
  }

  async personaRecentMatches(personaId: string, limit: number): Promise<PersonaMatchSample[]> {
    return [...this.matchHistory.values()]
      .flatMap((match) => {
        const seat =
          match.p1PersonaId === personaId ? "p1" : match.p2PersonaId === personaId ? "p2" : null;
        if (seat === null) return [];
        const deck = seat === "p1" ? match.p1Deck : match.p2Deck;
        return [
          {
            matchId: match.matchId,
            sample: {
              legend: deck.legend,
              won: match.winnerSeat === seat,
              finishedAt: match.finishedAt,
            },
          },
        ];
      })
      .sort((a, b) => b.sample.finishedAt - a.sample.finishedAt || (a.matchId < b.matchId ? 1 : -1))
      .slice(0, Math.max(0, Math.trunc(limit)))
      .map((entry) => entry.sample);
  }

  async legendResults(season: string, since = 0): Promise<LegendResult[]> {
    const totals = new Map<string, { games: number; wins: number }>();
    for (const match of this.matchHistory.values()) {
      if (match.season !== season || match.p1Deck.legend === match.p2Deck.legend) continue;
      if (match.finishedAt < since) continue;
      // Mesmo recorte das Estatísticas: os dois lados identificados e distintos.
      const p1 = match.p1AccountId ?? match.p1PersonaId;
      const p2 = match.p2AccountId ?? match.p2PersonaId;
      if (p1 === null || p1 === undefined || p2 === null || p2 === undefined || p1 === p2) continue;
      for (const [seat, deck] of [
        ["p1", match.p1Deck],
        ["p2", match.p2Deck],
      ] as const) {
        const row = totals.get(deck.legend) ?? { games: 0, wins: 0 };
        row.games += 1;
        if (match.winnerSeat === seat) row.wins += 1;
        totals.set(deck.legend, row);
      }
    }
    return [...totals]
      .map(([legend, row]) => ({ legend, ...row }))
      .sort((a, b) => (a.legend < b.legend ? -1 : 1));
  }

  async recordMatchHistory(input: MatchHistoryInput): Promise<MatchHistoryRecord> {
    validateMatchHistoryInput(input);
    const existing = this.matchHistory.get(input.matchId);
    if (existing !== undefined) return existing;
    const record: MatchHistoryRecord = {
      ...input,
      p1PersonaId: input.p1PersonaId ?? null,
      p2PersonaId: input.p2PersonaId ?? null,
      createdAt: input.createdAt ?? input.finishedAt,
    };
    this.matchHistory.set(record.matchId, record);
    return record;
  }

  async recordMatchHistoryDetails(
    input: MatchHistoryDetailsInput,
  ): Promise<MatchHistoryDetailsRecord> {
    validateMatchHistoryDetailsInput(input);
    const existing = this.matchHistoryDetails.get(input.matchId);
    if (existing !== undefined) return existing;
    if (!this.matchHistory.has(input.matchId)) {
      throw new Error(`Match history ${input.matchId} not found`);
    }
    const record: MatchHistoryDetailsRecord = {
      ...input,
      p1OpeningHand: input.p1OpeningHand === null ? null : [...input.p1OpeningHand],
      p2OpeningHand: input.p2OpeningHand === null ? null : [...input.p2OpeningHand],
      p1MulliganReturned: input.p1MulliganReturned === null ? null : [...input.p1MulliganReturned],
      p2MulliganReturned: input.p2MulliganReturned === null ? null : [...input.p2MulliganReturned],
      p1HandKept: input.p1HandKept === null ? null : [...input.p1HandKept],
      p2HandKept: input.p2HandKept === null ? null : [...input.p2HandKept],
      p1DeckCards: input.p1DeckCards.map((card) => ({ ...card })),
      p2DeckCards: input.p2DeckCards.map((card) => ({ ...card })),
      recordedAt: this.now(),
    };
    this.matchHistoryDetails.set(record.matchId, record);
    return record;
  }

  async getMatchHistoryDetails(matchId: string): Promise<MatchHistoryDetailsRecord | null> {
    return this.matchHistoryDetails.get(matchId) ?? null;
  }

  async listMatchHistory(filter: MatchHistoryFilter = {}): Promise<MatchHistoryRecord[]> {
    const max = Number.isFinite(filter.limit) ? Math.max(0, Math.trunc(filter.limit ?? 100)) : 100;
    return [...this.matchHistory.values()]
      .filter(
        (match) =>
          (filter.accountId === undefined ||
            match.p1AccountId === filter.accountId ||
            match.p2AccountId === filter.accountId) &&
          (filter.mode === undefined || match.mode === filter.mode) &&
          (filter.season === undefined || match.season === filter.season),
      )
      .sort((a, b) => {
        if (a.finishedAt !== b.finishedAt) return b.finishedAt - a.finishedAt;
        return a.matchId < b.matchId ? 1 : a.matchId > b.matchId ? -1 : 0;
      })
      .slice(0, max);
  }

  async listExpiredSeriesRooms(now: number): Promise<RoomRecord[]> {
    return [...this.rooms.values()].filter(
      (room) => room.expiresAt <= now && isOpenSeries(room.series),
    );
  }

  async recordSeriesGame(link: SeriesGameLink): Promise<boolean> {
    if (!this.seriesGames.has(link.matchId)) this.seriesGames.set(link.matchId, { ...link });
    return true;
  }

  /** Tests: the series a recorded game belongs to. */
  seriesGameOf(matchId: string): SeriesGameLink | null {
    return this.seriesGames.get(matchId) ?? null;
  }

  async getMatchHistory(matchId: string): Promise<MatchHistoryRecord | null> {
    return this.matchHistory.get(matchId) ?? null;
  }

  async getMatchHistorySummary(filter: MatchHistoryFilter = {}): Promise<MatchHistorySummary> {
    const rows = await this.listMatchHistory({
      ...(filter.accountId === undefined ? {} : { accountId: filter.accountId }),
      ...(filter.mode === undefined ? {} : { mode: filter.mode }),
      ...(filter.season === undefined ? {} : { season: filter.season }),
      limit: Number.MAX_SAFE_INTEGER,
    });
    const byMode = { casual: 0, ranked: 0 };
    for (const row of rows) byMode[row.mode] += 1;
    if (filter.accountId === undefined) {
      return { games: rows.length, byMode };
    }
    const accountId = filter.accountId;
    const accountByMode: Record<MatchMode, { games: number; wins: number; losses: number }> = {
      casual: { games: 0, wins: 0, losses: 0 },
      ranked: { games: 0, wins: 0, losses: 0 },
    };
    let wins = 0;
    for (const row of rows) {
      const bucket = accountByMode[row.mode];
      const won = row.winnerAccountId === accountId;
      bucket.games += 1;
      if (won) {
        bucket.wins += 1;
        wins += 1;
      } else {
        bucket.losses += 1;
      }
    }
    return {
      games: rows.length,
      byMode,
      account: {
        accountId,
        games: rows.length,
        wins,
        losses: rows.length - wins,
        byMode: accountByMode,
      },
    };
  }

  async sweep(now: number): Promise<number> {
    let removed = 0;
    for (const room of [...this.rooms.values()]) {
      if (room.expiresAt <= now) {
        this.deleteRoom(room);
        removed += 1;
      }
    }
    return removed;
  }

  async close(): Promise<void> {
    this.rooms.clear();
    this.roomsByCode.clear();
    this.matches.clear();
    this.rankedProfiles.clear();
    this.rankedMatches.clear();
    this.matchHistory.clear();
  }

  private deleteRoom(room: RoomRecord): void {
    this.rooms.delete(room.id);
    this.roomsByCode.delete(room.code);
    for (const match of [...this.matches.values()]) {
      if (match.roomId === room.id) this.matches.delete(match.id);
    }
  }
}
