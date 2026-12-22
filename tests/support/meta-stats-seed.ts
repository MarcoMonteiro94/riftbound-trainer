/**
 * Seed determinístico e em massa para os testes de banco do meta (#1289):
 * 20 mil partidas dentro de 2026-12, com contas distintas, espelhos,
 * partidas antigas sem detalhes, listas repetidas entre contas (para os decks
 * populares) e mãos com cópias repetidas. Usa INSERT ... SELECT FROM UNNEST em
 * lotes para caber no timeout dos testes de DB.
 */
import type postgres from "postgres";

export const META_SEED_MATCH_COUNT = 20_000;
export const META_SEED_SEASON = "2026-12";
export const META_SEED_LEGENDS = [
  "Annie - Dark Child",
  "Garen - Might of Demacia",
  "Lux - Lady of Luminosity",
  "Darius - Hand of Noxus",
  "Jinx - Loose Cannon",
  "Ahri - Nine-Tailed Fox",
] as const;

interface DeckCardSeed {
  readonly section: "main" | "rune" | "battlefield";
  readonly cardName: string;
  readonly copies: number;
}

interface DeckTemplate {
  readonly champion: string;
  readonly cards: readonly DeckCardSeed[];
}

const DECK_TEMPLATES: readonly DeckTemplate[] = [
  {
    champion: "Annie - Fiery",
    cards: [
      { section: "main", cardName: "Gust", copies: 2 },
      { section: "main", cardName: "Flash", copies: 2 },
      { section: "main", cardName: "Incinerate", copies: 1 },
      { section: "rune", cardName: "Fury Rune", copies: 6 },
      { section: "battlefield", cardName: "Void Gate", copies: 1 },
    ],
  },
  {
    champion: "Garen - Commander",
    cards: [
      { section: "main", cardName: "Daring Poro", copies: 2 },
      { section: "main", cardName: "Confront", copies: 1 },
      { section: "main", cardName: "Back to Back", copies: 1 },
      { section: "rune", cardName: "Body Rune", copies: 6 },
      { section: "battlefield", cardName: "Trifarian War Camp", copies: 1 },
    ],
  },
  {
    champion: "Annie - Stubborn",
    cards: [
      { section: "main", cardName: "Pouty Poro", copies: 2 },
      { section: "main", cardName: "Mystic Poro", copies: 2 },
      { section: "main", cardName: "Tibbers", copies: 1 },
      { section: "rune", cardName: "Chaos Rune", copies: 6 },
      { section: "battlefield", cardName: "Windswept Hillock", copies: 1 },
    ],
  },
  {
    champion: "Garen - Rugged",
    cards: [
      { section: "main", cardName: "Sneaky Deckhand", copies: 2 },
      { section: "main", cardName: "Traveling Merchant", copies: 2 },
      { section: "main", cardName: "Disintegrate", copies: 1 },
      { section: "rune", cardName: "Order Rune", copies: 6 },
      { section: "battlefield", cardName: "Altar to Unity", copies: 1 },
    ],
  },
  {
    champion: "Lux - Lady of Luminosity",
    cards: [
      { section: "main", cardName: "Firestorm", copies: 2 },
      { section: "main", cardName: "Morbid Return", copies: 2 },
      { section: "main", cardName: "Maddened Marauder", copies: 1 },
      { section: "rune", cardName: "Fury Rune", copies: 6 },
      { section: "battlefield", cardName: "Navori Fighting Pit", copies: 1 },
    ],
  },
];

const HAND_POOL = [
  "Gust",
  "Flash",
  "Incinerate",
  "Pouty Poro",
  "Daring Poro",
  "Confront",
  "Back to Back",
  "Tibbers",
];

const ACCOUNT_COUNT = 60;

function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fakeUuid(prefix: number, index: number): string {
  return `${prefix.toString(16).padStart(8, "0")}-0000-4000-8000-${index.toString(16).padStart(12, "0")}`;
}

function pick<T>(items: readonly T[], random: () => number): T {
  return items[Math.floor(random() * items.length)]!;
}

function handJson(random: () => number, allowEmptyReturn: boolean): string {
  const opening = [
    pick(HAND_POOL, random),
    pick(HAND_POOL, random),
    pick(HAND_POOL, random),
    pick(HAND_POOL, random),
  ];
  const returned = allowEmptyReturn ? [] : [pick(opening, random)];
  const kept = [
    pick(HAND_POOL, random),
    pick(HAND_POOL, random),
    pick(HAND_POOL, random),
    pick(HAND_POOL, random),
  ];
  return JSON.stringify({ opening, returned, kept });
}

export interface SeedLargeMetaOptions {
  readonly matches?: number;
  readonly seed?: number;
  readonly batchSize?: number;
  /** Temporada UTC `YYYY-MM` do seed; default `META_SEED_SEASON`. */
  readonly season?: string;
  /** Deslocamento dos ids (match/room) para seeds paralelos no mesmo banco. */
  readonly idOffset?: number;
}

/** Inserts the large deterministic dataset into an already-migrated local test DB. */
export async function seedLargeMetaDataset(
  sql: postgres.Sql,
  options: SeedLargeMetaOptions = {},
): Promise<void> {
  const total = options.matches ?? META_SEED_MATCH_COUNT;
  const batchSize = options.batchSize ?? 2_000;
  const random = mulberry32(options.seed ?? 1289);
  const accounts = Array.from({ length: ACCOUNT_COUNT }, (_, index) => fakeUuid(0x1000, index));
  const accountTemplates = accounts.map((_, index) => index % DECK_TEMPLATES.length);
  const season = options.season ?? META_SEED_SEASON;
  const idOffset = options.idOffset ?? 0;
  if (!Number.isInteger(idOffset) || idOffset < 0) {
    throw new RangeError("idOffset must be a non-negative integer");
  }
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(season)) {
    throw new RangeError("season must use YYYY-MM");
  }
  const [seasonYear, seasonMonth] = season.split("-").map(Number) as [number, number];
  const seasonStartMs = Date.UTC(seasonYear, seasonMonth - 1, 1, 0, 0, 0);
  const seasonSpanMs =
    Date.UTC(
      seasonMonth === 12 ? seasonYear + 1 : seasonYear,
      seasonMonth === 12 ? 0 : seasonMonth,
      1,
      0,
      0,
      0,
    ) -
    seasonStartMs -
    1;

  for (let batchStart = 0; batchStart < total; batchStart += batchSize) {
    const batchEnd = Math.min(total, batchStart + batchSize);
    const count = batchEnd - batchStart;

    const matchIds: string[] = [];
    const roomIds: string[] = [];
    const modes: string[] = [];
    const p1Accounts: string[] = [];
    const p2Accounts: string[] = [];
    const winnerAccounts: string[] = [];
    const winnerSeats: string[] = [];
    const p1Legends: string[] = [];
    const p2Legends: string[] = [];
    const p1Champions: string[] = [];
    const p2Champions: string[] = [];
    const finishedAts: string[] = [];
    const firstPlayers: (string | null)[] = [];
    const turns: (number | null)[] = [];
    const p1Scores: (number | null)[] = [];
    const p2Scores: (number | null)[] = [];
    const p1Openings: (string | null)[] = [];
    const p2Openings: (string | null)[] = [];
    const p1Returned: (string | null)[] = [];
    const p2Returned: (string | null)[] = [];
    const p1Kept: (string | null)[] = [];
    const p2Kept: (string | null)[] = [];
    const detailsAts: (string | null)[] = [];

    const cardMatchIds: string[] = [];
    const cardSeats: string[] = [];
    const cardSections: string[] = [];
    const cardNames: string[] = [];
    const cardCopies: number[] = [];

    for (let offset = 0; offset < count; offset += 1) {
      const index = batchStart + offset;
      const matchId = fakeUuid(0x2000, index + idOffset);
      const roomId = fakeUuid(0x3000, index + idOffset);
      const p1Index = Math.floor(random() * ACCOUNT_COUNT);
      const p2Index = (p1Index + 1 + Math.floor(random() * (ACCOUNT_COUNT - 1))) % ACCOUNT_COUNT;
      const p1Account = accounts[p1Index]!;
      const p2Account = accounts[p2Index]!;
      const p1Legend = pick(META_SEED_LEGENDS, random);
      const p2Legend = random() < 0.1 ? p1Legend : pick(META_SEED_LEGENDS, random);
      const mode = random() < 0.5 ? "ranked" : "casual";
      const winnerSeat = random() < 0.5 ? "p1" : "p2";
      const finishedAt = new Date(seasonStartMs + Math.floor(random() * seasonSpanMs));
      const oldMatch = index % 17 === 0;

      matchIds.push(matchId);
      roomIds.push(roomId);
      modes.push(mode);
      p1Accounts.push(p1Account);
      p2Accounts.push(p2Account);
      winnerAccounts.push(winnerSeat === "p1" ? p1Account : p2Account);
      winnerSeats.push(winnerSeat);
      p1Legends.push(p1Legend);
      p2Legends.push(p2Legend);
      finishedAts.push(finishedAt.toISOString());

      let p1Template = DECK_TEMPLATES[accountTemplates[p1Index]!]!;
      let p2Template = DECK_TEMPLATES[accountTemplates[p2Index]!]!;
      if (oldMatch) {
        firstPlayers.push(null);
        turns.push(null);
        p1Scores.push(null);
        p2Scores.push(null);
        p1Openings.push(null);
        p2Openings.push(null);
        p1Returned.push(null);
        p2Returned.push(null);
        p1Kept.push(null);
        p2Kept.push(null);
        detailsAts.push(null);
      } else {
        const orderKnown = index % 13 !== 0;
        firstPlayers.push(orderKnown ? (random() < 0.5 ? "p1" : "p2") : null);
        turns.push(index % 19 === 0 ? null : 1 + Math.floor(random() * 12));
        p1Scores.push(Math.floor(random() * 8));
        p2Scores.push(Math.floor(random() * 8));
        const p1Hand = JSON.parse(handJson(random, index % 7 === 0)) as {
          opening: string[];
          returned: string[];
          kept: string[];
        };
        const p2Hand = JSON.parse(handJson(random, index % 5 === 0)) as {
          opening: string[];
          returned: string[];
          kept: string[];
        };
        p1Openings.push(JSON.stringify(p1Hand.opening));
        p2Openings.push(JSON.stringify(p2Hand.opening));
        p1Returned.push(JSON.stringify(p1Hand.returned));
        p2Returned.push(JSON.stringify(p2Hand.returned));
        p1Kept.push(JSON.stringify(p1Hand.kept));
        p2Kept.push(JSON.stringify(p2Hand.kept));
        detailsAts.push(finishedAt.toISOString());

        if (index % 29 !== 0) {
          if (index % 11 === 0) {
            p1Template = DECK_TEMPLATES[(accountTemplates[p1Index]! + 1) % DECK_TEMPLATES.length]!;
          }
          if (index % 23 === 0) {
            p2Template = DECK_TEMPLATES[(accountTemplates[p2Index]! + 2) % DECK_TEMPLATES.length]!;
          }
          for (const [seat, template] of [
            ["p1", p1Template],
            ["p2", p2Template],
          ] as const) {
            for (const card of template.cards) {
              cardMatchIds.push(matchId);
              cardSeats.push(seat);
              cardSections.push(card.section);
              cardNames.push(card.cardName);
              cardCopies.push(card.copies);
            }
          }
        }
      }
      p1Champions.push(p1Template.champion);
      p2Champions.push(p2Template.champion);
    }

    await sql.begin(async (tx) => {
      await tx`
        insert into match_history (
          match_id, room_id, rematch_of, mode, season, started_at, finished_at,
          duration_ms, end_reason, winner_seat,
          p1_account_id, p2_account_id, winner_account_id,
          p1_deck_source, p1_deck_id, p1_deck_name, p1_legend, p1_champion,
          p2_deck_source, p2_deck_id, p2_deck_name, p2_legend, p2_champion,
          first_player, turns, p1_score, p2_score,
          p1_opening_hand, p2_opening_hand, p1_mulligan_returned, p2_mulligan_returned,
          p1_hand_kept, p2_hand_kept, details_recorded_at, created_at
        )
        select
          m.match_id, m.room_id, null, m.mode, ${season},
          m.finished_at::timestamptz - interval '60 seconds', m.finished_at::timestamptz,
          60000, 'victory', m.winner_seat,
          m.p1_account, m.p2_account, m.winner_account,
          'custom', null, 'Meta Deck', m.p1_legend, m.p1_champion,
          'custom', null, 'Meta Deck', m.p2_legend, m.p2_champion,
          m.first_player, m.turns, m.p1_score, m.p2_score,
          m.p1_opening::jsonb, m.p2_opening::jsonb,
          m.p1_returned::jsonb, m.p2_returned::jsonb,
          m.p1_kept::jsonb, m.p2_kept::jsonb,
          m.details_at::timestamptz, m.finished_at::timestamptz
        from unnest(
          ${matchIds}::uuid[],
          ${roomIds}::uuid[],
          ${modes}::text[],
          ${p1Accounts}::uuid[],
          ${p2Accounts}::uuid[],
          ${winnerAccounts}::uuid[],
          ${winnerSeats}::text[],
          ${p1Legends}::text[],
          ${p2Legends}::text[],
          ${p1Champions}::text[],
          ${p2Champions}::text[],
          ${finishedAts}::text[],
          ${firstPlayers}::text[],
          ${turns}::integer[],
          ${p1Scores}::integer[],
          ${p2Scores}::integer[],
          ${p1Openings}::text[],
          ${p2Openings}::text[],
          ${p1Returned}::text[],
          ${p2Returned}::text[],
          ${p1Kept}::text[],
          ${p2Kept}::text[],
          ${detailsAts}::text[]
        ) as m(
          match_id, room_id, mode, p1_account, p2_account, winner_account,
          winner_seat, p1_legend, p2_legend, p1_champion, p2_champion,
          finished_at, first_player, turns, p1_score, p2_score,
          p1_opening, p2_opening, p1_returned, p2_returned, p1_kept, p2_kept,
          details_at
        )`;
      if (cardMatchIds.length > 0) {
        await tx`
          insert into match_history_deck_cards (match_id, seat, section, card_name, copies)
          select * from unnest(
            ${cardMatchIds}::uuid[],
            ${cardSeats}::text[],
            ${cardSections}::text[],
            ${cardNames}::text[],
            ${cardCopies}::integer[]
          )`;
      }
    });
  }
}
