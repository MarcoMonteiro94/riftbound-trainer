import { describe, expect, it } from "vitest";
import {
  bestOfFor,
  botDeck,
  deckOrigin,
  deckProblem,
  formatCaption,
  formatName,
  matchHref,
  onlineDeckKey,
  parsePlayFormat,
  parsePlayMode,
  rankLines,
  SURPRISE_DECK,
} from "@/app/play/play-model";
import {
  localPlayDecks,
  playStarterDecks,
  playTournamentDecks,
  savedPlayDeck,
  type PlayDeckView,
} from "@/app/play/play-decks";
import { STARTER_DECKS } from "@/lib/sim/cards";

const [annie, garen] = playStarterDecks();
const starter = STARTER_DECKS[0]!;
const tournament = playTournamentDecks();

function draft(over: Partial<PlayDeckView> = {}): PlayDeckView {
  return {
    ...savedPlayDeck({
      id: "d1",
      name: "My draft",
      legend: starter.legend,
      champion: starter.champion,
      list: {
        legend: starter.legend,
        champion: starter.champion,
        mainDeck: [{ name: "Traveling Merchant", count: 3 }],
        runes: [],
        battlefields: [],
      },
      unscriptedCount: 0,
      isLegal: false,
    }),
    ...over,
  };
}

describe("remembered mode", () => {
  it("opens on Online with nothing stored and keeps the last mode", () => {
    expect(parsePlayMode(null, true)).toBe("casual");
    expect(parsePlayMode("bot", true)).toBe("bot");
    expect(parsePlayMode("ranked", true)).toBe("ranked");
    expect(parsePlayMode("nonsense", true)).toBe("casual");
  });

  it("never opens Ranked for a non-beta account", () => {
    expect(parsePlayMode("ranked", false)).toBe("casual");
  });
});

describe("deck state", () => {
  it("is ready for a legal deck", () => {
    expect(deckProblem(annie!)).toBeNull();
  });

  it("counts the cards a short Main Deck misses", () => {
    // 3 cards + the Chosen Champion.
    expect(deckProblem(draft())).toEqual({ kind: "short", count: 4, missing: 36 });
  });

  it("flags a 40-card deck that is still not legal", () => {
    expect(deckProblem(draft({ mainCount: 40 }))).toEqual({ kind: "illegal" });
  });

  it("lists an illegal local draft instead of hiding it", () => {
    const [view] = localPlayDecks([
      {
        id: "local-1",
        name: "Half built",
        list: {
          legend: starter.legend,
          champion: starter.champion,
          mainDeck: [{ name: "Traveling Merchant", count: 3 }],
          runes: [],
          battlefields: [],
        },
      },
    ]);
    expect(view).toMatchObject({ kind: "local", isLegal: false, mainCount: 4 });
    expect(view!.editHref).toBe("/decks/local/local-1");
  });

  it("names where a deck came from", () => {
    expect(deckOrigin(annie!)).toBe("Starter deck");
    expect(deckOrigin(draft())).toBe("Your deck");
    expect(deckOrigin(draft({ kind: "local" }))).toBe("Local draft");
    expect(deckOrigin(tournament[0]!)).toBe("1st, Las Vegas Regional");
  });
});

describe("online decks", () => {
  it("sends Starter and saved decks to the online server", () => {
    expect(onlineDeckKey(annie!)).toBe("starter:annie");
    expect(onlineDeckKey(draft())).toBe("saved:d1");
  });

  it("has no online key for tournament and local decks", () => {
    expect(onlineDeckKey(tournament[0]!)).toBeNull();
    expect(onlineDeckKey(draft({ kind: "local" }))).toBeNull();
  });
});

describe("the other side of the table", () => {
  const decks = [annie!, garen!, ...tournament, draft()];

  it("defaults to the other starter", () => {
    expect(botDeck(null, decks, "annie", 0)!.id).toBe("garen");
    expect(botDeck(null, decks, "garen", 0)!.id).toBe("annie");
  });

  it("keeps the chosen deck and falls back when it is gone", () => {
    expect(botDeck(tournament[0]!.id, decks, "annie", 0)!.id).toBe(tournament[0]!.id);
    expect(botDeck("deleted", decks, "annie", 0)!.id).toBe("garen");
    // An illegal deck cannot sit on the other side.
    expect(botDeck("d1", decks, "annie", 0)!.id).toBe("garen");
  });

  it("surprises with any legal deck, never an illegal one", () => {
    expect(botDeck(SURPRISE_DECK, decks, "annie", 0)!.id).toBe("annie");
    expect(botDeck(SURPRISE_DECK, decks, "annie", 0.999)!.id).toBe(tournament.at(-1)!.id);
  });
});

describe("practice link", () => {
  it("carries both decks, the bot level and who goes first", () => {
    const href = matchHref({
      mode: "bot",
      you: "annie",
      them: "garen",
      level: "mestre",
      first: "them",
    });
    expect(href).toBe("/practice?p1=annie&p2=garen&vs=bot&first=p2&level=mestre");
  });

  it("leaves the first player to the seed when random, and omits the level hot-seat", () => {
    const href = matchHref({
      mode: "seat",
      you: "garen",
      them: "annie",
      level: "mestre",
      first: "random",
    });
    expect(href).toBe("/practice?p1=garen&p2=annie&vs=hotseat");
  });

  it("starts you first as p1", () => {
    expect(
      matchHref({ mode: "seat", you: "annie", them: "garen", level: "normal", first: "you" }),
    ).toBe("/practice?p1=annie&p2=garen&vs=hotseat&first=p1");
  });
});

describe("ranked line", () => {
  it("shows the points on the button and the distance to the next rank", () => {
    expect(rankLines(1688, 12)).toEqual({
      tier: "gold",
      points: "Gold, 1,688",
      progress: "Gold, 12 to Platinum",
      next: "Platinum",
    });
  });

  it("shows the starting points before the first Ranked game", () => {
    expect(rankLines(1500, 0).progress).toBe("Silver, 1,500");
  });
});

describe("match format (#1488)", () => {
  it("remembers One game and takes best of 3 for anything else", () => {
    expect(parsePlayFormat("bo1")).toBe("bo1");
    expect(parsePlayFormat("bo3")).toBe("bo3");
    expect(parsePlayFormat(null)).toBe("bo3");
    expect(parsePlayFormat("five")).toBe("bo3");
  });

  it("keeps Ranked at best of 3 and follows the choice only online with people", () => {
    expect(bestOfFor("ranked", "bo1")).toBe(3);
    expect(bestOfFor("casual", "bo3")).toBe(3);
    expect(bestOfFor("casual", "bo1")).toBeUndefined();
    expect(bestOfFor("friend", "bo3")).toBe(3);
    expect(bestOfFor("friend", "bo1")).toBeUndefined();
    expect(bestOfFor("bot", "bo3")).toBeUndefined();
    expect(bestOfFor("seat", "bo3")).toBeUndefined();
  });

  it("names the format and how long it takes", () => {
    expect(formatName(3)).toBe("Best of 3");
    expect(formatName(undefined)).toBe("One game");
    expect(formatCaption(3)).toBe("Best of 3, about 45 min.");
    expect(formatCaption(undefined)).toBe("One game, about 18 min.");
  });
});
