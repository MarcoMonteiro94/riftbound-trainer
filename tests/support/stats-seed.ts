/**
 * Seed/cleanup isolado de estatísticas (S5, #1049) para DB/E2E: cria contas
 * de teste (auth.users/profiles), deck salvo + cartas, histórico, perfil/partida
 * ranked para o leaderboard e limpa tudo pelo id ao final. Só roda em Postgres
 * local/CI; a guarda `assertStatsTestDatabase` aborta se `DATABASE_URL` parecer
 * produção/Supabase ou não for loopback. Nunca toca o banco de produção.
 */
import postgres from "postgres";
import { assertStatsTestDatabase } from "./stats-database";
import {
  STATS_SEED_DEFAULT_SEASON,
  buildStatsSeedData,
  type StatsSeedData,
  type StatsSeedIdentifiers,
} from "./stats-fixtures";

export interface StatsSeedOptions {
  /** URL do Postgres local/CI; obrigatória quando `sql` não é passado. */
  readonly url?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly season?: string;
  /** Conexão já aberta (ex.: `tests/db/stats.test.ts`); o seed não a fecha. */
  readonly sql?: postgres.Sql;
}

export interface StatsSeed {
  readonly season: string;
  readonly accounts: StatsSeedIdentifiers["accounts"];
  readonly savedDeckId: string;
  readonly matchIds: StatsSeedIdentifiers["matchIds"];
  readonly rankedMatchId: string;
  readonly data: StatsSeedData;
  readonly sql: postgres.Sql;
  /** Remove todas as linhas criadas (idempotente). */
  cleanup(): Promise<void>;
  /** Encerra a conexão própria do seed; no-op quando `sql` foi injetado. */
  close(): Promise<void>;
}

export async function seedStatsData(options: StatsSeedOptions = {}): Promise<StatsSeed> {
  const data = buildStatsSeedData(options.season ?? STATS_SEED_DEFAULT_SEASON);
  const ids = data.ids;
  const database = assertStatsTestDatabase(
    options.url ?? process.env.DATABASE_URL,
    options.env ?? process.env,
  );
  let sql = options.sql;
  let ownsConnection = false;
  if (sql === undefined) {
    sql = postgres(database.url, { max: 1, onnotice: () => {} });
    ownsConnection = true;
  }
  const connection = sql;

  try {
    await connection.begin(async (tx) => {
      const accounts = [ids.accounts.player, ids.accounts.rival, ids.accounts.fallback];
      for (const account of accounts) {
        const metadata = account.displayName === null ? {} : { display_name: account.displayName };
        await tx`
          insert into auth.users (id, email, raw_user_meta_data)
          values (${account.id}, ${account.email}, ${JSON.stringify(metadata)}::jsonb)
          on conflict (id) do nothing`;
        await tx`
          insert into profiles (id, display_name)
          values (${account.id}, ${account.displayName})
          on conflict (id) do update set display_name = excluded.display_name`;
      }

      const deck = data.savedDeck;
      await tx`
        insert into decks (id, owner_id, name, legend, champion, format, is_legal)
        values (${deck.id}, ${deck.ownerId}, ${deck.name}, ${deck.legend}, ${deck.champion}, 'standard', true)`;
      for (const card of deck.cards) {
        await tx`
          insert into deck_cards (deck_id, card_name, slot, count)
          values (${deck.id}, ${card.cardName}, ${card.slot}, ${card.count})`;
      }

      for (const profile of data.rankedProfiles) {
        await tx`
          insert into ranked_profiles (account_id, season, rating, peak_rating, games, wins, losses)
          values (
            ${profile.accountId},
            ${profile.season},
            ${profile.rating},
            ${profile.peakRating},
            ${profile.games},
            ${profile.wins},
            ${profile.losses}
          )`;
      }

      const rankedMatch = data.rankedMatch;
      await tx`
        insert into ranked_matches (
          match_id, season, account_p1, account_p2, winner_seat, winner_account_id,
          reason, p1_rating_before, p1_rating_after, p2_rating_before, p2_rating_after,
          created_at
        ) values (
          ${rankedMatch.matchId},
          ${rankedMatch.season},
          ${rankedMatch.accountP1},
          ${rankedMatch.accountP2},
          ${rankedMatch.winnerSeat},
          ${rankedMatch.winnerAccountId},
          ${rankedMatch.reason},
          ${rankedMatch.p1RatingBefore},
          ${rankedMatch.p1RatingAfter},
          ${rankedMatch.p2RatingBefore},
          ${rankedMatch.p2RatingAfter},
          ${rankedMatch.createdAt.toISOString()}::timestamptz
        )`;

      for (const row of data.history) {
        await tx`
          insert into match_history (
            match_id, room_id, rematch_of, mode, season, started_at, finished_at,
            duration_ms, end_reason, winner_seat, p1_account_id, p2_account_id,
            winner_account_id,
            p1_deck_source, p1_deck_id, p1_deck_name, p1_legend, p1_champion,
            p2_deck_source, p2_deck_id, p2_deck_name, p2_legend, p2_champion,
            created_at
          ) values (
            ${row.matchId},
            ${row.roomId},
            ${row.rematchOf},
            ${row.mode},
            ${row.season},
            ${new Date(row.startedAt).toISOString()}::timestamptz,
            ${new Date(row.finishedAt).toISOString()}::timestamptz,
            ${row.durationMs},
            ${row.endReason},
            ${row.winnerSeat},
            ${row.p1AccountId},
            ${row.p2AccountId},
            ${row.winnerAccountId},
            ${row.p1Deck.source},
            ${row.p1Deck.deckId},
            ${row.p1Deck.name},
            ${row.p1Deck.legend},
            ${row.p1Deck.champion},
            ${row.p2Deck.source},
            ${row.p2Deck.deckId},
            ${row.p2Deck.name},
            ${row.p2Deck.legend},
            ${row.p2Deck.champion},
            ${new Date(row.createdAt ?? row.finishedAt).toISOString()}::timestamptz
          )`;
      }
    });
  } catch (error) {
    if (ownsConnection) await connection.end();
    throw error;
  }

  const cleanup = async (): Promise<void> => {
    const accounts = [ids.accounts.player, ids.accounts.rival, ids.accounts.fallback];
    await connection.begin(async (tx) => {
      await tx`
        delete from match_history
        where match_id in (${ids.matchIds.casual}, ${ids.matchIds.ranked})`;
      await tx`
        delete from ranked_matches
        where match_id = ${ids.matchIds.ranked}`;
      await tx`
        delete from ranked_profiles
        where season = ${ids.season}
          and account_id in (${accounts[0]!.id}, ${accounts[1]!.id}, ${accounts[2]!.id})`;
      await tx`delete from decks where id = ${ids.savedDeckId}`;
      await tx`
        delete from auth.users
        where id in (${accounts[0]!.id}, ${accounts[1]!.id}, ${accounts[2]!.id})`;
    });
  };

  return {
    season: ids.season,
    accounts: ids.accounts,
    savedDeckId: ids.savedDeckId,
    matchIds: ids.matchIds,
    rankedMatchId: data.rankedMatch.matchId,
    data,
    sql: connection,
    cleanup,
    close: async () => {
      if (ownsConnection) await connection.end();
    },
  };
}
