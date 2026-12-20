import { describe, expect, it, vi } from "vitest";
import { createDeckHandler, updateDeckHandler } from "@/app/decks/deck-handlers";
import { STARTER_DECKS } from "@/lib/sim/cards";

const list = STARTER_DECKS[0]!;
const untouchedDb = () =>
  vi.fn(() => {
    throw new Error("the database was touched");
  });

describe("deck handlers validate alternate art (#1019)", () => {
  it("rejects an unofficial print id before touching the database", async () => {
    const getDb = untouchedDb();
    const result = await createDeckHandler(getDb, {
      name: "Art deck",
      list,
      cardArts: { "Traveling Merchant": "not-a-print" },
    });
    expect(result).toEqual({
      ok: false,
      code: "invalid",
      error: "not-a-print is not an official printing of Traveling Merchant.",
    });
    expect(getDb).not.toHaveBeenCalled();
  });

  it("rejects art for a card outside the deck and oversized maps", async () => {
    const getDb = untouchedDb();
    expect(
      await updateDeckHandler(getDb, {
        id: "00000000-0000-4000-8000-000000000000",
        name: "Art deck",
        list,
        cardArts: { "Vi - Destructive": "pr-036a-298" },
      }),
    ).toEqual({ ok: false, code: "invalid", error: "Vi - Destructive is not in this deck." });
    const huge = Object.fromEntries(
      Array.from({ length: 201 }, (_, index) => [`Card ${index}`, "ogn-036-298"]),
    );
    expect(
      await createDeckHandler(getDb, { name: "Art deck", list, cardArts: huge }),
    ).toMatchObject({ ok: false, code: "invalid" });
    expect(getDb).not.toHaveBeenCalled();
  });
});
