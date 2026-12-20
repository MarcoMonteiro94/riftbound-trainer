import { describe, expect, it, vi } from "vitest";
import {
  createDeckHandler,
  deleteDeckHandler,
  getDeckHandler,
  listDecksHandler,
  updateDeckHandler,
  type GetDb,
} from "@/app/decks/deck-handlers";
import { DECKS_UNAVAILABLE_MESSAGE } from "@/app/decks/messages";
import { STARTER_DECKS } from "@/lib/sim/cards";

const list = STARTER_DECKS[0]!;

/** `getDb` is never called when the input is rejected: no connection, no query. */
function untouchedDb() {
  const getDb = vi.fn(() => {
    throw new Error("the database was touched");
  });
  return getDb;
}

describe("deck action handlers: input validation (no database)", () => {
  const bad: [string, unknown][] = [
    ["undefined", undefined],
    ["a string", "deck"],
    ["no name", { list }],
    ["an empty name", { name: "   ", list }],
    ["a too long name", { name: "x".repeat(81), list }],
    ["no list", { name: "Deck" }],
    [
      "an ownerId from the client",
      { name: "Deck", list, ownerId: "11111111-1111-4111-8111-111111111111" },
    ],
    ["a malformed list", { name: "Deck", list: { legend: "L" } }],
    ["a zero count", { name: "Deck", list: { ...list, mainDeck: [{ name: "A", count: 0 }] } }],
    [
      "a fractional count",
      { name: "Deck", list: { ...list, mainDeck: [{ name: "A", count: 1.5 }] } },
    ],
  ];

  it.each(bad)("createDeckHandler rejects %s", async (_label, input) => {
    const getDb = untouchedDb();
    const result = await createDeckHandler(getDb, input);
    expect(result).toMatchObject({ ok: false, code: "invalid", error: "Invalid deck data." });
    expect(getDb).not.toHaveBeenCalled();
  });

  it("updateDeckHandler rejects a non-uuid id", async () => {
    const getDb = untouchedDb();
    const result = await updateDeckHandler(getDb, { id: "1", name: "Deck", list });
    expect(result).toMatchObject({ ok: false, code: "invalid", error: "Invalid deck data." });
    expect(getDb).not.toHaveBeenCalled();
  });

  it("get and delete reject a non-uuid id", async () => {
    const getDb = untouchedDb();
    expect(await getDeckHandler(getDb, "nope")).toMatchObject({ ok: false });
    expect(await deleteDeckHandler(getDb, 42)).toMatchObject({ ok: false });
    expect(getDb).not.toHaveBeenCalled();
  });
});

describe("deck action handlers: persistence errors", () => {
  const configErrorDb: GetDb = () => {
    throw new Error("DATABASE_URL is not set (see .env.example)");
  };
  const connectionErrorDb: GetDb = () => {
    throw new Error("connect ECONNREFUSED 127.0.0.1:55422");
  };

  it.each([
    ["missing DATABASE_URL", configErrorDb],
    ["connection refused", connectionErrorDb],
  ])("maps %s to unavailable on create, update, get, delete and list", async (_label, getDb) => {
    const expected = {
      ok: false,
      code: "unavailable",
      error: DECKS_UNAVAILABLE_MESSAGE,
    };
    expect(await createDeckHandler(getDb, { name: "Deck", list })).toEqual(expected);
    expect(
      await updateDeckHandler(getDb, {
        id: "00000000-0000-4000-8000-000000000000",
        name: "Deck",
        list,
      }),
    ).toEqual(expected);
    expect(await getDeckHandler(getDb, "00000000-0000-4000-8000-000000000000")).toEqual(expected);
    expect(await deleteDeckHandler(getDb, "00000000-0000-4000-8000-000000000000")).toEqual(
      expected,
    );
    expect(await listDecksHandler(getDb)).toEqual(expected);
  });

  it("maps a missing row to not_found, distinct from invalid and unavailable", async () => {
    const id = "00000000-0000-4000-8000-000000000000";
    const emptyDb = {
      select: () => ({ from: () => ({ where: async () => [] }) }),
      delete: () => ({ where: () => ({ returning: async () => [] }) }),
      transaction: async (run: (tx: unknown) => Promise<boolean>) =>
        run({
          update: () => ({
            set: () => ({
              where: () => ({ returning: async () => [] }),
            }),
          }),
          delete: () => ({ where: async () => undefined }),
          insert: () => ({ values: async () => undefined }),
        }),
    } as unknown as ReturnType<GetDb>;
    const getDb: GetDb = () => emptyDb;
    expect(await getDeckHandler(getDb, id)).toEqual({
      ok: false,
      code: "not_found",
      error: "Deck not found.",
    });
    expect(await deleteDeckHandler(getDb, id)).toEqual({
      ok: false,
      code: "not_found",
      error: "Deck not found.",
    });
    expect(await updateDeckHandler(getDb, { id, name: "Deck", list })).toEqual({
      ok: false,
      code: "not_found",
      error: "Deck not found.",
    });
  });
});
