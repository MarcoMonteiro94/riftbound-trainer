import { describe, expect, it, vi } from "vitest";
import {
  createDeckHandler,
  deleteDeckHandler,
  getDeckHandler,
  updateDeckHandler,
} from "@/app/decks/deck-handlers";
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
    expect(result).toMatchObject({ ok: false, error: "Invalid deck data." });
    expect(getDb).not.toHaveBeenCalled();
  });

  it("updateDeckHandler rejects a non-uuid id", async () => {
    const getDb = untouchedDb();
    const result = await updateDeckHandler(getDb, { id: "1", name: "Deck", list });
    expect(result).toMatchObject({ ok: false, error: "Invalid deck data." });
    expect(getDb).not.toHaveBeenCalled();
  });

  it("get and delete reject a non-uuid id", async () => {
    const getDb = untouchedDb();
    expect(await getDeckHandler(getDb, "nope")).toMatchObject({ ok: false });
    expect(await deleteDeckHandler(getDb, 42)).toMatchObject({ ok: false });
    expect(getDb).not.toHaveBeenCalled();
  });
});
