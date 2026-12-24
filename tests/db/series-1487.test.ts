/**
 * Melhor de 3 (#1487) no Postgres: a série vai no jsonb `online_rooms.seats`
 * sem migration, o `bo1` grava a sala de sempre e o vínculo jogo → série é
 * opcional (0024).
 */

import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createRoom,
  deleteExpiredRooms,
  findRoomByCode,
  listExpiredSeriesRooms,
  updateRoom,
} from "@/lib/db/online";
import { listSeriesGames, recordSeriesGame } from "@/lib/db/series";
import { newSeries, type RoomDeckSnapshot } from "@/lib/sim/online";
import { createTestDatabase, type TestDatabase } from "./support/test-database";

let test: TestDatabase;

beforeAll(async () => {
  test = await createTestDatabase("series_1487");
});

afterAll(async () => {
  await test.drop();
});

const snapshot: RoomDeckSnapshot = {
  list: {
    legend: "l",
    champion: "c",
    mainDeck: [{ name: "m", count: 39 }],
    runes: [{ name: "r", count: 12 }],
    battlefields: ["a", "b", "c"],
    sideboard: [{ name: "s", count: 1 }],
  },
  meta: { name: "Deck", legend: "l", champion: "c" } as RoomDeckSnapshot["meta"],
  cosmetics: { playmat: "p", cardback: "c" } as unknown as RoomDeckSnapshot["cosmetics"],
  cardArts: {},
};

const seats = { p1: { name: "Alice", tokenHash: "a" }, p2: { name: "Bob", tokenHash: "b" } };

const rawSeats = async (code: string) => {
  const [row] = await test.sql<{ seats: Record<string, unknown> }[]>`
    select seats from online_rooms where code = ${code}
  `;
  return row!.seats;
};

async function historyRow(matchId: string): Promise<void> {
  const winner = randomUUID();
  await test.sql`
    insert into match_history (match_id, room_id, mode, season, started_at, finished_at,
      duration_ms, end_reason, winner_seat, p1_account_id, p2_account_id, winner_account_id,
      p1_deck_source, p1_deck_name, p1_legend, p1_champion,
      p2_deck_source, p2_deck_name, p2_legend, p2_champion)
    values (${matchId}, ${randomUUID()}, 'casual', '2026-12', now(), now(), 1, 'concede', 'p1',
      ${winner}, ${randomUUID()}, ${winner},
      'starter', 'd', 'l', 'c', 'starter', 'd', 'l', 'c')
  `;
}

describe("best of 3 in Postgres (#1487)", () => {
  it("writes exactly the seats of a single game", async () => {
    await createRoom(test.db, { code: "SINGLE", hostSeat: "p1", seats });
    expect(await rawSeats("SINGLE")).toEqual(seats);
    const room = await findRoomByCode(test.db, "SINGLE");
    expect(room!.seats).toEqual(seats);
    expect(room).not.toHaveProperty("series");
  });

  it("keeps the series with the room and reads the seats without it", async () => {
    const created = await createRoom(test.db, {
      code: "SERIES",
      hostSeat: "p1",
      seats,
      series: { bestOf: 3, state: null },
    });
    expect(created.series).toEqual({ bestOf: 3, state: null });
    expect(created.seats).toEqual(seats);
    const state = newSeries(randomUUID(), { p1: snapshot, p2: snapshot });
    await updateRoom(test.db, { ...created, series: { bestOf: 3, state } });
    const resumed = await findRoomByCode(test.db, "SERIES");
    expect(resumed!.series).toEqual({ bestOf: 3, state });
    expect(resumed!.seats).toEqual(seats);
  });

  it("keeps an expired open series until the sweep", async () => {
    const state = newSeries(randomUUID(), { p1: snapshot, p2: snapshot });
    const created = await createRoom(test.db, {
      code: "LEFTOP",
      hostSeat: "p1",
      seats,
      series: { bestOf: 3, state },
    });
    await createRoom(test.db, { code: "LEFTSG", hostSeat: "p1", seats });
    const later = created.expiresAt + 1;

    const expired = await listExpiredSeriesRooms(test.db, later);
    expect(expired.map((room) => room.code)).toContain("LEFTOP");
    expect(expired.map((room) => room.code)).not.toContain("LEFTSG");
    await expect(findRoomByCode(test.db, "LEFTOP", later)).resolves.toBeNull();
    await expect(rawSeats("LEFTOP")).resolves.toHaveProperty("series");

    await updateRoom(test.db, {
      ...created,
      series: { bestOf: 3, state: { ...state, winner: "p1", endedBy: "games" } },
    });
    const open = await listExpiredSeriesRooms(test.db, later);
    expect(open.map((room) => room.code)).not.toContain("LEFTOP");
    await deleteExpiredRooms(test.db, later);
  });

  it("links a game to its series once", async () => {
    const link = { matchId: randomUUID(), seriesId: randomUUID(), game: 1 };
    await historyRow(link.matchId);
    await expect(recordSeriesGame(test.db, link)).resolves.toBe(true);
    await expect(recordSeriesGame(test.db, link)).resolves.toBe(true);
    await expect(listSeriesGames(test.db, link.seriesId)).resolves.toEqual([link]);
  });

  it("plays on without the optional table", async () => {
    await test.sql`drop table match_series_games`;
    const link = { matchId: randomUUID(), seriesId: randomUUID(), game: 1 };
    await expect(recordSeriesGame(test.db, link)).resolves.toBe(false);
    await expect(listSeriesGames(test.db, link.seriesId)).resolves.toEqual([]);
  });
});
