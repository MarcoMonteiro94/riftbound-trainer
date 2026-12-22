// @vitest-environment jsdom
import { describe, expect, it, beforeEach } from "vitest";
import { emptyDeckList, STARTER_DECKS } from "@/lib/sim/cards";
import {
  clearAllDrafts,
  clearDraft,
  draftKey,
  readDraft,
  writeDraft,
} from "@/app/decks/deck-draft";

const annie = STARTER_DECKS[0]!;

beforeEach(() => {
  window.localStorage.clear();
});

describe("deck drafts", () => {
  it("keeps one key per saved deck and a shared key for a new deck", () => {
    expect(draftKey("abc")).toBe("riftbound.deck-draft.abc");
    expect(draftKey(null)).toBe("riftbound.deck-draft.new");
  });

  it("round-trips a draft and clears it", () => {
    const list = {
      legend: annie.legend,
      champion: annie.champion,
      mainDeck: annie.mainDeck.filter((e) => e.name !== annie.champion),
      runes: annie.runes,
      battlefields: annie.battlefields,
    };
    writeDraft("deck-1", { name: "My Annie", list });
    expect(readDraft("deck-1")).toEqual({ name: "My Annie", list });
    expect(readDraft("deck-2")).toBeNull();
    clearDraft("deck-1");
    expect(readDraft("deck-1")).toBeNull();
  });

  it("stores the new-deck draft under the shared key", () => {
    writeDraft(null, { name: "Fresh", list: emptyDeckList() });
    expect(readDraft(null)).toEqual({ name: "Fresh", list: emptyDeckList() });
    expect(readDraft("some-id")).toBeNull();
  });

  it("clears every deck draft without touching unrelated storage", () => {
    writeDraft(null, { name: "Fresh", list: emptyDeckList() });
    writeDraft("deck-1", { name: "My Annie", list: emptyDeckList() });
    window.localStorage.setItem("riftbound.theme", "dark");
    window.sessionStorage.setItem(draftKey(null), "other-tab");

    clearAllDrafts();

    expect(
      Object.keys(window.localStorage).filter((key) => key.startsWith("riftbound.deck-draft.")),
    ).toEqual([]);
    expect(window.localStorage.getItem("riftbound.theme")).toBe("dark");
    expect(window.sessionStorage.getItem(draftKey(null))).toBe("other-tab");
    window.sessionStorage.clear();
  });

  it("ignores malformed or invalid stored data", () => {
    window.localStorage.setItem(draftKey(null), "not json");
    expect(readDraft(null)).toBeNull();
    window.localStorage.setItem(draftKey(null), JSON.stringify({ name: "Bad", list: {} }));
    expect(readDraft(null)).toBeNull();
    window.localStorage.setItem(draftKey(null), JSON.stringify({ list: emptyDeckList() }));
    expect(readDraft(null)).toBeNull();
  });
});
