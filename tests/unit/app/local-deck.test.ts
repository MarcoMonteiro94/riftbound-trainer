// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  deleteLocalDeck,
  isLocalDeckId,
  LOCAL_DECKS_STORAGE_KEY,
  newLocalDeckId,
  readLocalDeck,
  readLocalDecks,
  writeLocalDeck,
} from "@/app/decks/local-deck";
import { STARTER_DECKS } from "@/lib/sim/cards";

const annie = STARTER_DECKS[0]!;
const list = {
  legend: annie.legend,
  champion: annie.champion,
  mainDeck: annie.mainDeck,
  runes: annie.runes,
  battlefields: annie.battlefields,
};

beforeEach(() => {
  window.localStorage.clear();
});

describe("local deck drafts", () => {
  it("writes, reopens and updates a local draft by id", () => {
    const record = writeLocalDeck({ name: "Local Annie", list, isLegal: true });
    expect(isLocalDeckId(record.id)).toBe(true);
    expect(readLocalDeck(record.id)).toMatchObject({
      id: record.id,
      name: "Local Annie",
      isLegal: true,
      list,
    });

    writeLocalDeck({ id: record.id, name: "Renamed", list, isLegal: false });
    const all = readLocalDecks();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ id: record.id, name: "Renamed", isLegal: false });
  });

  it("deletes a local draft and ignores corrupted storage", () => {
    const record = writeLocalDeck({ name: "Gone", list });
    deleteLocalDeck(record.id);
    expect(readLocalDeck(record.id)).toBeNull();

    window.localStorage.setItem(LOCAL_DECKS_STORAGE_KEY, "{not json");
    expect(readLocalDecks()).toEqual([]);

    window.localStorage.setItem(
      LOCAL_DECKS_STORAGE_KEY,
      JSON.stringify([{ id: "not-local", name: "Bad", list }, { id: "local-1" }]),
    );
    expect(readLocalDecks()).toEqual([]);
  });

  it("generates unique local ids", () => {
    expect(newLocalDeckId()).not.toBe(newLocalDeckId());
  });
});
