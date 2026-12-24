/**
 * Fase 7 Online — protocolo v1 (seção 5.2 de docs/online-architecture.md).
 *
 * Todo cliente→servidor é validado por Zod; todo servidor→cliente é tipado e
 * construído no servidor. Envelopes têm limite de tamanho separado por direção
 * (64 KiB cliente→servidor, 1 MiB servidor→cliente para snapshots longos) e
 * versão fixa (`v: 1`). Este módulo é puro: sem rede, relógio ou storage.
 */

import { z } from "zod";
import {
  ILLEGAL_INTENT_CODES,
  intentSchema,
  seatSchema,
  type CardDefinition,
  type CardDefinitionMap,
  type GameEvent,
  type GameState,
  type IllegalIntentCode,
  type IntentInput,
  type IntentType,
  type Seat,
} from "@/lib/sim/engine";
import { DECK_ISSUE_CODES, type DeckIssue, type DeckList } from "@/lib/sim/cards/deck-list";
import {
  cardbackIdSchema,
  playmatIdSchema,
  type CardbackId,
  type PlaymatId,
} from "@/lib/cosmetics";
import { SEASON_PATTERN } from "./ranked";

export const PROTOCOL_VERSION = 1 as const;
/** Client→server frame limit (hello, intents, deck choices). */
export const MAX_MESSAGE_BYTES = 64 * 1024;
/** Server→client frame limit: welcome/resume/matchStart/state carry big snapshots. */
export const MAX_SERVER_MESSAGE_BYTES = 1024 * 1024;
export const MAX_NAME_LENGTH = 24;
export const MAX_AUTH_TOKEN_LENGTH = 4096;

/** Matchmaking modes (F8): casual is the backwards-compatible default. */
export const MATCH_MODES = ["casual", "ranked"] as const;
export type MatchMode = (typeof MATCH_MODES)[number];

export const TRANSPORT_ERROR_CODES = [
  "invalid_message",
  "unsupported_version",
  "unauthorized",
  "account_required",
  "room_not_found",
  "room_full",
  "not_ready",
  "invalid_deck",
  "seat_mismatch",
  "invalid_reference",
  "stale_seq",
  "rate_limited",
  "message_too_large",
  "offline",
  "internal_error",
  "storage_error",
  "replaced",
  "not_allowed",
  "replay_drift",
] as const;
export type TransportErrorCode = (typeof TRANSPORT_ERROR_CODES)[number];

export type RejectionCode = TransportErrorCode | IllegalIntentCode;

const UNIQUE_REJECTION_CODES = [
  ...new Set<string>([...TRANSPORT_ERROR_CODES, ...ILLEGAL_INTENT_CODES]),
] as unknown as readonly [RejectionCode, ...RejectionCode[]];
export const REJECTION_CODES = UNIQUE_REJECTION_CODES;

export const transportErrorCodeSchema = z.enum(TRANSPORT_ERROR_CODES);
export const rejectionCodeSchema = z.enum(REJECTION_CODES);

export type Role = "player" | "spectator";

/** Cosméticos de um assento (enum fechado do pack, nunca URL/path livre). */
export interface SeatCosmeticsView {
  readonly playmat: PlaymatId;
  readonly cardback: CardbackId;
}

export type MatchCosmetics = Readonly<Record<Seat, SeatCosmeticsView>>;

/** Alt art segura por viewer: assento → (nome da carta visível → URL oficial resolvida no servidor). */
export type AltArtMap = Readonly<Record<Seat, Readonly<Record<string, string>>>>;

export type DeckChoice =
  | {
      readonly kind: "starter";
      readonly id: "annie" | "garen";
      readonly cosmetics?: SeatCosmeticsView;
      readonly cardArts?: Readonly<Record<string, string>>;
    }
  | {
      readonly kind: "saved";
      readonly id: string;
      readonly cosmetics?: SeatCosmeticsView;
      readonly cardArts?: Readonly<Record<string, string>>;
    }
  | {
      readonly kind: "list";
      readonly list: DeckList;
      readonly cosmetics?: SeatCosmeticsView;
      readonly cardArts?: Readonly<Record<string, string>>;
    };

export interface WireLogEntry {
  readonly intent: { readonly type: IntentType; readonly seat: Seat };
  readonly events: readonly GameEvent[];
  readonly seen: Readonly<Record<string, string>>;
}

export interface MatchClocks {
  readonly actionDeadlineAt: Partial<Record<Seat, number>>;
  readonly disconnectDeadlineAt: Partial<Record<Seat, number>>;
}

/** The player's own Ranked profile for one UTC-month season (never another account's). */
export interface RankedProfileView {
  readonly season: string;
  readonly rating: number;
  readonly peakRating: number;
  readonly games: number;
  readonly wins: number;
  readonly losses: number;
}

/** Own Ranked rating change for one finished match (#1177), sent per seat only. */
export interface RankedResultView {
  readonly matchId: string;
  readonly season: string;
  readonly previousRating: number;
  readonly profile: RankedProfileView;
}

export interface PresenceView {
  readonly seats: Record<Seat, { readonly connected: boolean; readonly name: string }>;
  readonly spectators: number;
}

export interface RematchView {
  readonly status: "idle" | "waiting" | "starting";
  readonly votes: readonly Seat[];
}

/** History controls exposed by the server for practice rooms (Undo/Redo). */
export interface HistoryView {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** Applied steps among the undoable history (0 = at the locked baseline). */
  readonly position: number;
  readonly total: number;
}

export interface MatchSnapshot {
  readonly matchId: string;
  readonly seq: number;
  readonly view: GameState;
  readonly defs: CardDefinitionMap;
  readonly legal: readonly IntentInput[];
  readonly log: readonly WireLogEntry[];
  readonly clocks: MatchClocks;
  readonly presence: PresenceView;
  readonly rematch: RematchView;
  readonly practice: boolean;
  readonly history: HistoryView;
  readonly mode: MatchMode;
  /** Cosméticos por assento (default Archive Gold quando ausente, quadros antigos). */
  readonly cosmetics?: MatchCosmetics;
  /** Alt art visível para este viewer (nunca inclui carta oculta). */
  readonly altArt?: AltArtMap;
  /** Own Ranked result already applied when the match was finished (#1177). */
  readonly rankedResult?: RankedResultView;
  /** Rating update failed for this finished match; the result stays final (#1177). */
  readonly rankedResultError?: string;
}

export interface RoomView {
  readonly code: string;
  readonly hostSeat: Seat;
  readonly status: "lobby" | "playing" | "finished" | "closed";
  readonly seed?: number;
  readonly seats: Partial<Record<Seat, SeatView>>;
  readonly matchId: string | null;
  readonly rematch: RematchView;
  readonly spectatorCount: number;
  readonly canSpectate: boolean;
  readonly practice: boolean;
  readonly mode: MatchMode;
  /** Whether the finished match has a `match_history` row ready to view (#1117). */
  readonly historyAvailable?: boolean;
  /** Cosméticos dos assentos (opcional em clientes antigos). */
  readonly cosmetics?: MatchCosmetics;
  /** Own and opponent Matchmaking rating for a ranked room (never stored or public elsewhere). */
  readonly ratings?: Partial<Record<Seat, number>>;
  /** Best of 3 room, only told to sockets that opened with `?series=1` (#1488). */
  readonly bestOf?: 3;
}

export interface SeatView {
  readonly seat: Seat;
  readonly name: string;
  readonly connected: boolean;
  readonly ready: boolean;
  readonly deck?: { readonly name: string; readonly legend: string; readonly champion: string };
}

/** One seat's picture of a best-of-3 series (#1487, docs/best-of-3.md). */
export interface SeriesView {
  readonly id: string;
  readonly bestOf: 3;
  readonly phase: "game" | "between" | "over";
  /** The game being played; between games, the next one. */
  readonly game: number;
  readonly wins: Readonly<Record<Seat, number>>;
  readonly games: readonly {
    readonly matchId: string;
    readonly done: boolean;
    /** Null while being played, or after a draw. */
    readonly winner: Seat | null;
    /** Final points (#1488); absent while the game runs or in an older series. */
    readonly points?: Readonly<Record<Seat, number>>;
  }[];
  /** Battlefield definition ids each seat can no longer bring (488.5). */
  readonly usedBattlefields: Readonly<Record<Seat, readonly string[]>>;
  readonly winner: Seat | null;
  readonly endedBy: "games" | "concede" | null;
  readonly between?: {
    readonly deadlineAt: number;
    /** Time left when the message was sent, so a skewed client clock does not matter. */
    readonly remainingMs?: number;
    readonly sideboarding: boolean;
    /** Who chooses the turn order in the next game; null after a draw. */
    readonly chooser: Seat | null;
    readonly ready: Readonly<Record<Seat, boolean>>;
    /** This server takes `seriesUnready`; an older one does not send it. */
    readonly canUnready?: true;
  };
  /** The only public fact about a sideboard. */
  readonly sideboardCount: Readonly<Record<Seat, number>>;
  /** The viewer's own list for the current or next game; absent for spectators. */
  readonly deck?: DeckList;
  /** The list `seriesReady` swaps apply to, once the viewer sent a different one. */
  readonly previousDeck?: DeckList;
}

export type ClientMessage =
  | {
      readonly type: "hello";
      readonly v: typeof PROTOCOL_VERSION;
      readonly action: "create" | "join" | "resume" | "spectate";
      readonly roomCode?: string;
      readonly token?: string;
      readonly name?: string;
      readonly deck?: DeckChoice;
      readonly seed?: number;
      /** Practice room: both seats can Undo/Redo moves (default false). */
      readonly practice?: boolean;
      /** Supabase Auth access token optional (#1003), verified server-side. */
      readonly authToken?: string;
      /** Best of 3 on `create` (#1487); absent is a single game. */
      readonly bestOf?: 3;
    }
  | {
      /** Ready for the next game of a series, with its sideboard changes (#1487). */
      readonly type: "seriesReady";
      readonly v: typeof PROTOCOL_VERSION;
      /** The next game's number, so a late message never applies to a later one. */
      readonly game: number;
      readonly swaps: readonly { readonly out: string; readonly in: string }[];
      readonly champion?: string;
    }
  /** Takes `seriesReady` back before the next game starts; the list sent is kept. */
  | { readonly type: "seriesUnready"; readonly v: typeof PROTOCOL_VERSION; readonly game: number }
  /** Concede the whole series, during a game or between games (#1487). */
  | { readonly type: "seriesConcede"; readonly v: typeof PROTOCOL_VERSION }
  | {
      readonly type: "deck";
      readonly v: typeof PROTOCOL_VERSION;
      readonly deck: DeckChoice;
    }
  | { readonly type: "ready"; readonly v: typeof PROTOCOL_VERSION; readonly ready: boolean }
  | {
      readonly type: "intent";
      readonly v: typeof PROTOCOL_VERSION;
      readonly intentId: string;
      readonly expectedSeq: number;
      readonly intent: IntentInput;
    }
  | {
      readonly type: "undo";
      readonly v: typeof PROTOCOL_VERSION;
      readonly intentId: string;
      readonly expectedSeq: number;
    }
  | {
      readonly type: "redo";
      readonly v: typeof PROTOCOL_VERSION;
      readonly intentId: string;
      readonly expectedSeq: number;
    }
  | { readonly type: "rematch"; readonly v: typeof PROTOCOL_VERSION }
  | { readonly type: "leave"; readonly v: typeof PROTOCOL_VERSION }
  | {
      readonly type: "queue";
      readonly v: typeof PROTOCOL_VERSION;
      readonly action: "join" | "cancel";
      readonly deck?: DeckChoice;
      readonly name?: string;
      /** Casual when omitted (old clients keep the Quick match flow). */
      readonly mode?: MatchMode;
      /** Best of 3 (#1487); only pairs with the same format. Absent is a single game. */
      readonly bestOf?: 3;
      /** Supabase Auth access token optional (#1003), verified server-side. */
      readonly authToken?: string;
    }
  | { readonly type: "ping"; readonly v: typeof PROTOCOL_VERSION; readonly nonce: number };

export type ServerMessage =
  /** Sent only to connections that opened the socket with `?series=1` (#1487). */
  | { readonly type: "series"; readonly v: typeof PROTOCOL_VERSION; readonly series: SeriesView }
  | {
      readonly type: "welcome";
      readonly v: typeof PROTOCOL_VERSION;
      readonly role: Role;
      readonly seat?: Seat;
      readonly roomCode: string;
      readonly token?: string;
      readonly room: RoomView;
      readonly snapshot?: MatchSnapshot;
    }
  | { readonly type: "room"; readonly v: typeof PROTOCOL_VERSION; readonly room: RoomView }
  | {
      readonly type: "matchStart";
      readonly v: typeof PROTOCOL_VERSION;
      readonly snapshot: MatchSnapshot;
    }
  | {
      readonly type: "state";
      readonly v: typeof PROTOCOL_VERSION;
      readonly matchId: string;
      readonly seq: number;
      readonly view: GameState;
      readonly legal: readonly IntentInput[];
      readonly defsAdded: Readonly<Record<string, CardDefinition>>;
      readonly entry: WireLogEntry;
      readonly clocks: MatchClocks;
      readonly presence: PresenceView;
      readonly rematch: RematchView;
      readonly history?: HistoryView;
      readonly cosmetics?: MatchCosmetics;
      readonly altArt?: AltArtMap;
    }
  | {
      /** Full snapshot resync after Undo/Redo (seq keeps increasing monotonically). */
      readonly type: "stateSync";
      readonly v: typeof PROTOCOL_VERSION;
      readonly snapshot: MatchSnapshot;
    }
  | {
      readonly type: "rejected";
      readonly v: typeof PROTOCOL_VERSION;
      readonly intentId?: string;
      readonly code: RejectionCode;
      readonly message: string;
      readonly seq: number;
    }
  | {
      readonly type: "rematch";
      readonly v: typeof PROTOCOL_VERSION;
      readonly rematch: RematchView;
    }
  | {
      readonly type: "presence";
      readonly v: typeof PROTOCOL_VERSION;
      readonly presence: PresenceView;
    }
  | {
      /** Updated action/disconnect deadlines after a presence change (#1125). */
      readonly type: "clocks";
      readonly v: typeof PROTOCOL_VERSION;
      readonly clocks: MatchClocks;
    }
  | {
      readonly type: "queue";
      readonly v: typeof PROTOCOL_VERSION;
      readonly state: "waiting" | "matched" | "cancelled";
      readonly mode: MatchMode;
      /** 1-based position among waiting tickets of the same mode, on waiting only. */
      readonly position?: number;
      /** The player's own Ranked profile when authenticated (never an opponent's). */
      readonly rating?: RankedProfileView;
      readonly roomCode?: string;
      readonly seat?: Seat;
      readonly token?: string;
      /** Ranked Matchmaking ratings per seat on matched (before rehydration). */
      readonly ratings?: Partial<Record<Seat, number>>;
      /** The ticket is for a best of 3 (only sockets with `?series=1` hold one). */
      readonly bestOf?: 3;
    }
  | {
      readonly type: "rankedResult";
      readonly v: typeof PROTOCOL_VERSION;
      readonly matchId: string;
      /** Own rating change when the update succeeded; null on failure. */
      readonly result: RankedResultView | null;
      /** Player-safe message when the rating update failed; null on success. */
      readonly error: string | null;
    }
  | {
      readonly type: "pong";
      readonly v: typeof PROTOCOL_VERSION;
      readonly nonce: number;
      readonly now: number;
    }
  | {
      readonly type: "error";
      readonly v: typeof PROTOCOL_VERSION;
      readonly code: RejectionCode;
      readonly message: string;
      /** Deck construction issues, present with `invalid_deck`. */
      readonly issues?: readonly DeckIssue[];
      /** It refuses a `series*` message of this socket (only with `?series=1`). */
      readonly about?: "series";
    };

/** `series*` client messages, whose refusals say they are about the series. */
export const isSeriesRequest = (type: ClientMessage["type"]): boolean =>
  type === "seriesReady" || type === "seriesUnready" || type === "seriesConcede";

export type MessageParseErrorCode = "invalid_message" | "message_too_large" | "unsupported_version";

export type MessageParseResult<T> =
  | { readonly ok: true; readonly message: T }
  | {
      readonly ok: false;
      readonly code: MessageParseErrorCode;
      readonly message: string;
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isEvent(value: unknown): value is GameEvent {
  return isRecord(value) && typeof value.kind === "string";
}

function isCardDefinition(value: unknown): value is CardDefinition {
  return isRecord(value) && typeof value.id === "string" && typeof value.name === "string";
}

/** Bytes of the UTF-8 JSON representation of `value`, for the envelope size limits. */
export function messageByteLength(value: unknown): number {
  let text: string;
  if (typeof value === "string") {
    text = value;
  } else {
    try {
      text = JSON.stringify(value) ?? "";
    } catch {
      return Number.POSITIVE_INFINITY;
    }
  }
  return new TextEncoder().encode(text).length;
}

const roomCodeSchema = z
  .string()
  .min(4)
  .max(16)
  .regex(/^[A-Z2-9]{4,16}$/, "Room code must be 4-16 uppercase letters or digits");
const tokenSchema = z.string().min(1).max(256);
const nameSchema = z.string().min(1).max(MAX_NAME_LENGTH);
const seatNameSchema = z.string().min(1).max(64);
const intentIdSchema = z.string().min(1).max(128);
const matchIdSchema = z.string().min(1).max(128);
const seedSchema = z.number().int().min(0).max(0xffffffff);
const expectedSeqSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const seqSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const nonceSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const deadlineSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const messageTextSchema = z.string().min(1).max(4096);
const historyViewSchema = z.strictObject({
  canUndo: z.boolean(),
  canRedo: z.boolean(),
  position: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  total: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});
const deckCardNameSchema = z.string().min(1).max(120);
const authTokenSchema = z.string().min(1).max(MAX_AUTH_TOKEN_LENGTH);
const matchModeSchema = z.enum(MATCH_MODES);
const seasonSchema = z.string().regex(SEASON_PATTERN, "Season must be YYYY-MM");
const rankedProfileViewSchema = z.strictObject({
  season: seasonSchema,
  rating: z.number().int().min(0).max(1_000_000),
  peakRating: z.number().int().min(0).max(1_000_000),
  games: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  wins: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  losses: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});
const rankedResultViewSchema = z.strictObject({
  matchId: matchIdSchema,
  season: seasonSchema,
  previousRating: z.number().int().min(0).max(1_000_000),
  profile: rankedProfileViewSchema,
});

const deckListEntrySchema = z.strictObject({
  name: deckCardNameSchema,
  count: z.number().int().min(1).max(99),
});

export const seatCosmeticsViewSchema = z.strictObject({
  playmat: playmatIdSchema,
  cardback: cardbackIdSchema,
});

export const matchCosmeticsSchema = z.strictObject({
  p1: seatCosmeticsViewSchema,
  p2: seatCosmeticsViewSchema,
});

const altArtSeatSchema = z
  .record(deckCardNameSchema, z.url({ protocol: /^https$/ }))
  .refine((map) => Object.keys(map).length <= 200, "Too many alternate art entries");
const altArtMapSchema = z.strictObject({ p1: altArtSeatSchema, p2: altArtSeatSchema });

const cardArtOverridesSchema = z
  .record(deckCardNameSchema, z.string().min(1).max(120))
  .refine((map) => Object.keys(map).length <= 200, "Too many alternate art selections");

const boundedDeckListSchema = z.strictObject({
  legend: deckCardNameSchema,
  champion: deckCardNameSchema,
  mainDeck: z.array(deckListEntrySchema).max(200),
  runes: z.array(deckListEntrySchema).max(200),
  battlefields: z.array(deckCardNameSchema).max(10),
  sideboard: z.array(deckListEntrySchema).max(200).optional(),
});

export const deckChoiceSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("starter"),
    id: z.enum(["annie", "garen"]),
    cosmetics: seatCosmeticsViewSchema.optional(),
    cardArts: cardArtOverridesSchema.optional(),
  }),
  z.strictObject({
    kind: z.literal("saved"),
    id: z.string().min(1).max(128),
    cosmetics: seatCosmeticsViewSchema.optional(),
    cardArts: cardArtOverridesSchema.optional(),
  }),
  z.strictObject({
    kind: z.literal("list"),
    list: boundedDeckListSchema,
    cosmetics: seatCosmeticsViewSchema.optional(),
    cardArts: cardArtOverridesSchema.optional(),
  }),
]);

const roleSchema = z.enum(["player", "spectator"]);

const INTENT_TYPES = [
  "concede",
  "activateRune",
  "chooseBattlefield",
  "chooseTurnOrder",
  "mulligan",
  "startGame",
  "endTurn",
  "passPriority",
  "passFocus",
  "playCard",
  "hide",
  "activateAbility",
  "decide",
  "standardMove",
] as const satisfies readonly IntentType[];
const intentTypeSchema = z.enum(INTENT_TYPES);

/** Validates an intent against the engine schema, keeping the input shape. */
const intentInputSchema = z.custom<IntentInput>((value) => intentSchema.safeParse(value).success, {
  message: "Invalid intent",
});

const viewSchema = z.custom<GameState>(isRecord, { message: "Invalid game state" });
const defsSchema = z.record(
  z.string(),
  z.custom<CardDefinition>(isCardDefinition, { message: "Invalid card definition" }),
);
const legalSchema = z.array(intentInputSchema).max(2048);

export const wireLogEntrySchema = z.strictObject({
  intent: z.strictObject({ type: intentTypeSchema, seat: seatSchema }),
  events: z.array(z.custom<GameEvent>(isEvent, { message: "Invalid game event" })).max(2000),
  seen: z.record(z.string(), z.string()),
});

export const matchClocksSchema = z.strictObject({
  actionDeadlineAt: z.strictObject({
    p1: deadlineSchema.optional(),
    p2: deadlineSchema.optional(),
  }),
  disconnectDeadlineAt: z.strictObject({
    p1: deadlineSchema.optional(),
    p2: deadlineSchema.optional(),
  }),
});

export const presenceViewSchema = z.strictObject({
  seats: z.strictObject({
    p1: z.strictObject({ connected: z.boolean(), name: seatNameSchema }),
    p2: z.strictObject({ connected: z.boolean(), name: seatNameSchema }),
  }),
  spectators: z.number().int().min(0),
});

export const rematchViewSchema = z.strictObject({
  status: z.enum(["idle", "waiting", "starting"]),
  votes: z
    .array(seatSchema)
    .max(2)
    .refine((seats) => new Set(seats).size === seats.length, "votes must not repeat a seat"),
});

export const seatViewSchema = z.strictObject({
  seat: seatSchema,
  name: seatNameSchema,
  connected: z.boolean(),
  ready: z.boolean(),
  deck: z
    .strictObject({
      name: deckCardNameSchema,
      legend: deckCardNameSchema,
      champion: deckCardNameSchema,
    })
    .optional(),
});

export const roomViewSchema = z.strictObject({
  code: roomCodeSchema,
  hostSeat: seatSchema,
  status: z.enum(["lobby", "playing", "finished", "closed"]),
  seed: seedSchema.optional(),
  seats: z.strictObject({ p1: seatViewSchema.optional(), p2: seatViewSchema.optional() }),
  matchId: matchIdSchema.nullable(),
  rematch: rematchViewSchema,
  spectatorCount: z.number().int().min(0),
  canSpectate: z.boolean(),
  practice: z.boolean(),
  mode: matchModeSchema.default("casual"),
  historyAvailable: z.boolean().optional(),
  cosmetics: matchCosmeticsSchema.optional(),
  ratings: z
    .strictObject({
      p1: z.number().int().min(0).max(1_000_000).optional(),
      p2: z.number().int().min(0).max(1_000_000).optional(),
    })
    .optional(),
  bestOf: z.literal(3).optional(),
});

export const matchSnapshotSchema = z.strictObject({
  matchId: matchIdSchema,
  seq: seqSchema,
  view: viewSchema,
  defs: defsSchema,
  legal: legalSchema,
  log: z.array(wireLogEntrySchema).max(5000),
  clocks: matchClocksSchema,
  presence: presenceViewSchema,
  rematch: rematchViewSchema,
  practice: z.boolean(),
  history: historyViewSchema,
  mode: matchModeSchema.default("casual"),
  cosmetics: matchCosmeticsSchema.optional(),
  altArt: altArtMapSchema.optional(),
  rankedResult: rankedResultViewSchema.optional(),
  rankedResultError: messageTextSchema.optional(),
});

export const clientHelloMessageSchema = z.strictObject({
  type: z.literal("hello"),
  v: z.literal(PROTOCOL_VERSION),
  action: z.enum(["create", "join", "resume", "spectate"]),
  roomCode: roomCodeSchema.optional(),
  token: tokenSchema.optional(),
  name: nameSchema.optional(),
  deck: deckChoiceSchema.optional(),
  seed: seedSchema.optional(),
  practice: z.boolean().optional(),
  authToken: authTokenSchema.optional(),
  bestOf: z.literal(3).optional(),
});

export const clientSeriesReadyMessageSchema = z.strictObject({
  type: z.literal("seriesReady"),
  v: z.literal(PROTOCOL_VERSION),
  game: z.number().int().min(2).max(1000),
  // A sideboard has at most 10 cards, each swap moves one of them.
  swaps: z.array(z.strictObject({ out: deckCardNameSchema, in: deckCardNameSchema })).max(20),
  champion: deckCardNameSchema.optional(),
});

export const clientSeriesUnreadyMessageSchema = z.strictObject({
  type: z.literal("seriesUnready"),
  v: z.literal(PROTOCOL_VERSION),
  game: z.number().int().min(2).max(1000),
});

export const clientSeriesConcedeMessageSchema = z.strictObject({
  type: z.literal("seriesConcede"),
  v: z.literal(PROTOCOL_VERSION),
});

export const clientDeckMessageSchema = z.strictObject({
  type: z.literal("deck"),
  v: z.literal(PROTOCOL_VERSION),
  deck: deckChoiceSchema,
});

export const clientReadyMessageSchema = z.strictObject({
  type: z.literal("ready"),
  v: z.literal(PROTOCOL_VERSION),
  ready: z.boolean(),
});

export const clientIntentMessageSchema = z.strictObject({
  type: z.literal("intent"),
  v: z.literal(PROTOCOL_VERSION),
  intentId: intentIdSchema,
  expectedSeq: expectedSeqSchema,
  intent: intentInputSchema,
});

export const clientUndoMessageSchema = z.strictObject({
  type: z.literal("undo"),
  v: z.literal(PROTOCOL_VERSION),
  intentId: intentIdSchema,
  expectedSeq: expectedSeqSchema,
});

export const clientRedoMessageSchema = z.strictObject({
  type: z.literal("redo"),
  v: z.literal(PROTOCOL_VERSION),
  intentId: intentIdSchema,
  expectedSeq: expectedSeqSchema,
});

export const clientRematchMessageSchema = z.strictObject({
  type: z.literal("rematch"),
  v: z.literal(PROTOCOL_VERSION),
});

export const clientLeaveMessageSchema = z.strictObject({
  type: z.literal("leave"),
  v: z.literal(PROTOCOL_VERSION),
});

export const clientQueueMessageSchema = z.strictObject({
  type: z.literal("queue"),
  v: z.literal(PROTOCOL_VERSION),
  action: z.enum(["join", "cancel"]),
  deck: deckChoiceSchema.optional(),
  name: nameSchema.optional(),
  mode: matchModeSchema.optional(),
  bestOf: z.literal(3).optional(),
  authToken: authTokenSchema.optional(),
});

export const clientPingMessageSchema = z.strictObject({
  type: z.literal("ping"),
  v: z.literal(PROTOCOL_VERSION),
  nonce: nonceSchema,
});

function withMessageLimit<T extends z.ZodType>(schema: T, limit: number): T {
  return schema.refine((value) => messageByteLength(value) <= limit, {
    message: `Message exceeds ${limit} bytes`,
  }) as unknown as T;
}

export const clientMessageSchema = withMessageLimit(
  z.discriminatedUnion("type", [
    clientHelloMessageSchema,
    clientDeckMessageSchema,
    clientReadyMessageSchema,
    clientIntentMessageSchema,
    clientUndoMessageSchema,
    clientRedoMessageSchema,
    clientRematchMessageSchema,
    clientLeaveMessageSchema,
    clientQueueMessageSchema,
    clientPingMessageSchema,
    clientSeriesReadyMessageSchema,
    clientSeriesUnreadyMessageSchema,
    clientSeriesConcedeMessageSchema,
  ]),
  MAX_MESSAGE_BYTES,
);

export const welcomeMessageSchema = z.strictObject({
  type: z.literal("welcome"),
  v: z.literal(PROTOCOL_VERSION),
  role: roleSchema,
  seat: seatSchema.optional(),
  roomCode: roomCodeSchema,
  token: tokenSchema.optional(),
  room: roomViewSchema,
  snapshot: matchSnapshotSchema.optional(),
});

export const roomMessageSchema = z.strictObject({
  type: z.literal("room"),
  v: z.literal(PROTOCOL_VERSION),
  room: roomViewSchema,
});

export const matchStartMessageSchema = z.strictObject({
  type: z.literal("matchStart"),
  v: z.literal(PROTOCOL_VERSION),
  snapshot: matchSnapshotSchema,
});

export const stateMessageSchema = z.strictObject({
  type: z.literal("state"),
  v: z.literal(PROTOCOL_VERSION),
  matchId: matchIdSchema,
  seq: seqSchema,
  view: viewSchema,
  legal: legalSchema,
  defsAdded: defsSchema,
  entry: wireLogEntrySchema,
  clocks: matchClocksSchema,
  presence: presenceViewSchema,
  rematch: rematchViewSchema,
  history: historyViewSchema.optional(),
  cosmetics: matchCosmeticsSchema.optional(),
  altArt: altArtMapSchema.optional(),
});

export const stateSyncMessageSchema = z.strictObject({
  type: z.literal("stateSync"),
  v: z.literal(PROTOCOL_VERSION),
  snapshot: matchSnapshotSchema,
});

export const rejectedMessageSchema = z.strictObject({
  type: z.literal("rejected"),
  v: z.literal(PROTOCOL_VERSION),
  intentId: intentIdSchema.optional(),
  code: rejectionCodeSchema,
  message: messageTextSchema,
  seq: seqSchema,
});

export const serverRematchMessageSchema = z.strictObject({
  type: z.literal("rematch"),
  v: z.literal(PROTOCOL_VERSION),
  rematch: rematchViewSchema,
});

export const presenceMessageSchema = z.strictObject({
  type: z.literal("presence"),
  v: z.literal(PROTOCOL_VERSION),
  presence: presenceViewSchema,
});

export const clocksMessageSchema = z.strictObject({
  type: z.literal("clocks"),
  v: z.literal(PROTOCOL_VERSION),
  clocks: matchClocksSchema,
});

export const serverQueueMessageSchema = z.strictObject({
  type: z.literal("queue"),
  v: z.literal(PROTOCOL_VERSION),
  state: z.enum(["waiting", "matched", "cancelled"]),
  mode: matchModeSchema.default("casual"),
  position: z.number().int().min(1).max(1_000_000).optional(),
  rating: rankedProfileViewSchema.optional(),
  roomCode: roomCodeSchema.optional(),
  seat: seatSchema.optional(),
  token: tokenSchema.optional(),
  ratings: z
    .strictObject({
      p1: z.number().int().min(0).max(1_000_000).optional(),
      p2: z.number().int().min(0).max(1_000_000).optional(),
    })
    .optional(),
  bestOf: z.literal(3).optional(),
});

export { matchModeSchema, rankedProfileViewSchema, seasonSchema };

const seriesPair = <T extends z.ZodType>(schema: T) => z.strictObject({ p1: schema, p2: schema });
const seriesCountSchema = z.number().int().min(0).max(1000);

export const seriesMessageSchema = z.strictObject({
  type: z.literal("series"),
  v: z.literal(PROTOCOL_VERSION),
  series: z.strictObject({
    id: matchIdSchema,
    bestOf: z.literal(3),
    phase: z.enum(["game", "between", "over"]),
    game: seriesCountSchema,
    wins: seriesPair(seriesCountSchema),
    games: z
      .array(
        z.strictObject({
          matchId: matchIdSchema,
          done: z.boolean(),
          winner: seatSchema.nullable(),
          points: seriesPair(seriesCountSchema).optional(),
        }),
      )
      .max(1000),
    usedBattlefields: seriesPair(z.array(z.string().min(1).max(128)).max(3)),
    winner: seatSchema.nullable(),
    endedBy: z.enum(["games", "concede"]).nullable(),
    between: z
      .strictObject({
        deadlineAt: deadlineSchema,
        remainingMs: z.number().int().min(0).optional(),
        sideboarding: z.boolean(),
        chooser: seatSchema.nullable(),
        ready: seriesPair(z.boolean()),
        canUnready: z.literal(true).optional(),
      })
      .optional(),
    sideboardCount: seriesPair(seriesCountSchema),
    deck: boundedDeckListSchema.optional(),
    previousDeck: boundedDeckListSchema.optional(),
  }),
});

export const rankedResultMessageSchema = z.strictObject({
  type: z.literal("rankedResult"),
  v: z.literal(PROTOCOL_VERSION),
  matchId: matchIdSchema,
  result: rankedResultViewSchema.nullable(),
  error: messageTextSchema.nullable(),
});

export const pongMessageSchema = z.strictObject({
  type: z.literal("pong"),
  v: z.literal(PROTOCOL_VERSION),
  nonce: nonceSchema,
  now: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});

const deckIssueSchema = z.strictObject({
  code: z.enum(DECK_ISSUE_CODES),
  message: z.string().min(1).max(512),
  cards: z.array(deckCardNameSchema).max(60).optional(),
});

export const errorMessageSchema = z.strictObject({
  type: z.literal("error"),
  v: z.literal(PROTOCOL_VERSION),
  code: rejectionCodeSchema,
  message: messageTextSchema,
  issues: z.array(deckIssueSchema).max(32).optional(),
  about: z.literal("series").optional(),
});

export const serverMessageSchema = withMessageLimit(
  z.discriminatedUnion("type", [
    welcomeMessageSchema,
    roomMessageSchema,
    matchStartMessageSchema,
    stateMessageSchema,
    stateSyncMessageSchema,
    rejectedMessageSchema,
    serverRematchMessageSchema,
    presenceMessageSchema,
    clocksMessageSchema,
    serverQueueMessageSchema,
    rankedResultMessageSchema,
    pongMessageSchema,
    errorMessageSchema,
    seriesMessageSchema,
  ]),
  MAX_SERVER_MESSAGE_BYTES,
);

function parseEnvelope<T>(
  raw: unknown,
  schema: z.ZodType<T>,
  limit: number,
): MessageParseResult<T> {
  const tooLarge = (): MessageParseResult<T> => ({
    ok: false,
    code: "message_too_large",
    message: `Message exceeds ${limit} bytes`,
  });
  let value: unknown = raw;
  if (typeof raw === "string") {
    if (messageByteLength(raw) > limit) return tooLarge();
    try {
      value = JSON.parse(raw);
    } catch {
      return { ok: false, code: "invalid_message", message: "Invalid message: not valid JSON" };
    }
  }
  if (messageByteLength(value) > limit) return tooLarge();
  if (isRecord(value) && "v" in value && value.v !== PROTOCOL_VERSION) {
    return {
      ok: false,
      code: "unsupported_version",
      message: `Unsupported protocol version ${String(value.v)}`,
    };
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    return { ok: false, code: "invalid_message", message: `Invalid message: ${detail}` };
  }
  return { ok: true, message: parsed.data };
}

/** Parse one client message (object or JSON text), enforcing version and size limits. */
export function parseClientMessage(raw: unknown): MessageParseResult<ClientMessage> {
  return parseEnvelope(
    raw,
    clientMessageSchema as unknown as z.ZodType<ClientMessage>,
    MAX_MESSAGE_BYTES,
  );
}

/** Parse one server message (object or JSON text), enforcing version and size limits. */
export function parseServerMessage(raw: unknown): MessageParseResult<ServerMessage> {
  return parseEnvelope(
    raw,
    serverMessageSchema as unknown as z.ZodType<ServerMessage>,
    MAX_SERVER_MESSAGE_BYTES,
  );
}
