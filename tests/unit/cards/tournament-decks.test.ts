import { describe, expect, it } from "vitest";
import {
  DUEL_BATTLEFIELDS_PER_PLAYER,
  OPENING_HAND_SIZE,
  RUNE_DECK_SIZE,
  SEATS,
  assertConservation,
  createGame,
  type CardType,
} from "@/lib/sim/engine";
import {
  STARTER_DECKS,
  TOURNAMENT_DECKS,
  cardIdOf,
  deckListSchema,
  findCatalogCard,
  findTournamentDeck,
  placementLabel,
  toCardDefinition,
  tournamentDateLabel,
  tournamentDeckConfig,
  tournamentDeckDefinitions,
  unsupportedCards,
  validateDeck,
} from "@/lib/sim/cards";
import { TOKEN_DEFINITIONS } from "@/lib/sim/cards/tokens";

const MAIN_DECK_SIZE = 40;
const total = (entries: readonly { count: number }[]) =>
  entries.reduce((sum, entry) => sum + entry.count, 0);

function distinctNames(deck: (typeof TOURNAMENT_DECKS)[number]): string[] {
  return [
    deck.legend,
    deck.champion,
    ...deck.mainDeck.map((entry) => entry.name),
    ...(deck.sideboard ?? []).map((entry) => entry.name),
    ...deck.runes.map((entry) => entry.name),
    ...deck.battlefields,
  ];
}

function typeOf(name: string): CardType {
  const card = findCatalogCard(name);
  if (card === undefined) throw new Error(`${name} is not in the catalog`);
  return toCardDefinition(card).type;
}

describe("TOURNAMENT_DECKS (#1231)", () => {
  it("has nine tournament lists (#1524 adds Vex) with unique ids and legends, separate from the starters", () => {
    expect(TOURNAMENT_DECKS).toHaveLength(9);
    expect(new Set(TOURNAMENT_DECKS.map((deck) => deck.id)).size).toBe(9);
    expect(new Set(TOURNAMENT_DECKS.map((deck) => deck.legend)).size).toBe(9);
    const starterIds = new Set(STARTER_DECKS.map((deck) => deck.id));
    const starterLegends = new Set(STARTER_DECKS.map((deck) => deck.legend));
    for (const deck of TOURNAMENT_DECKS) {
      expect(starterIds.has(deck.id), deck.id).toBe(false);
      expect(starterLegends.has(deck.legend), deck.legend).toBe(false);
    }
  });

  it("records event, date, placement, players and source URL for every deck", () => {
    for (const deck of TOURNAMENT_DECKS) {
      expect(deck.event, deck.id).not.toBe("");
      expect(deck.placement, deck.id).toBeGreaterThanOrEqual(1);
      expect(deck.players, deck.id).toBeGreaterThan(100);
      expect(deck.sourceUrl, deck.id).toMatch(/^https:\/\//);
      expect(deck.date, deck.id).toMatch(/^2026-12-\d{2}$/);
      expect(deck.endDate ?? deck.date, deck.id).toMatch(/^2026-12-\d{2}$/);
    }
    const lasVegas = TOURNAMENT_DECKS.filter((deck) =>
      deck.event.includes("Las Vegas Regional Championship 2026"),
    );
    const qingdao = TOURNAMENT_DECKS.filter((deck) =>
      deck.event.includes("Qingdao Regional Open 2026"),
    );
    expect(lasVegas).toHaveLength(8);
    expect(qingdao).toHaveLength(1);
    expect(lasVegas.every((deck) => deck.players === 373 && deck.date === "2026-12-11")).toBe(true);
    expect(qingdao[0]!.players).toBe(1240);
    expect(qingdao[0]!.date).toBe("2026-12-05");
    expect(qingdao[0]!.placement).toBe(2);
    expect(qingdao[0]!.legend).toBe("Diana - Scorn of the Moon");
    const fiora = TOURNAMENT_DECKS.find((deck) => deck.legend === "Fiora - Grand Duelist");
    expect(fiora?.placement).toBe(8);
    expect(fiora?.sourceUrl).toBe("https://riftwatch.gg/decks/rc-las-vegas-2026-asiptofu/");
  });

  it("has the Vex list of the Las Vegas Regional (#1524)", () => {
    const vex = findTournamentDeck("vex-gloomist")!;
    expect(vex.name).toBe("Vex – Gloomist");
    expect(vex.legend).toBe("Vex - Gloomist");
    expect(vex.champion).toBe("Vex - Apathetic");
    expect(vex.placement).toBe(31);
    expect(vex.sourceUrl).toBe("https://riftwatch.gg/decks/rc-las-vegas-2026-tcr-ch0b1/");
    expect(total(vex.mainDeck)).toBe(39);
    expect(vex.runes).toEqual([
      { name: "Calm Rune", count: 5 },
      { name: "Chaos Rune", count: 7 },
    ]);
    expect(vex.battlefields).toEqual([
      "Bandle Scouts' Academy",
      "Hunters' Circle",
      "Startipped Peak",
    ]);
  });

  it("formats placements and event dates in English", () => {
    expect([1, 2, 3, 4, 6, 8, 9, 11, 12, 13, 21].map(placementLabel)).toEqual([
      "1st",
      "2nd",
      "3rd",
      "4th",
      "6th",
      "8th",
      "9th",
      "11th",
      "12th",
      "13th",
      "21st",
    ]);
    expect(tournamentDateLabel({ date: "2026-12-11", endDate: "2026-12-13" })).toBe(
      "Dec 11–13, 2026",
    );
    expect(tournamentDateLabel({ date: "2026-12-05", endDate: "2026-12-06" })).toBe(
      "Dec 5–6, 2026",
    );
    expect(tournamentDateLabel({ date: "2026-12-05" })).toBe("Dec 5, 2026");
  });

  it("brings the sideboard of all nine lists: 10 cards each (#1486)", () => {
    for (const deck of TOURNAMENT_DECKS) {
      expect(deck.sideboard, deck.id).toBeDefined();
      expect(total(deck.sideboard ?? []), deck.id).toBe(10);
      const copies = new Map<string, number>();
      for (const entry of [
        deck.champion ? [{ name: deck.champion, count: 1 }] : [],
        deck.mainDeck,
        deck.sideboard ?? [],
      ].flat())
        copies.set(entry.name, (copies.get(entry.name) ?? 0) + entry.count);
      for (const [name, count] of copies)
        expect(count, `${deck.id}: ${name}`).toBeLessThanOrEqual(3);
    }
  });

  describe.each(TOURNAMENT_DECKS.map((deck) => [deck.name, deck] as const))("%s", (_, deck) => {
    it("is a legal 40 / 12 / 3 list in the catalog schema", () => {
      expect(deckListSchema.safeParse(deck).success).toBe(true);
      expect(total(deck.mainDeck) + 1).toBe(MAIN_DECK_SIZE);
      expect(total(deck.runes)).toBe(RUNE_DECK_SIZE);
      expect(deck.battlefields).toHaveLength(DUEL_BATTLEFIELDS_PER_PLAYER);
      expect(new Set(deck.battlefields).size).toBe(DUEL_BATTLEFIELDS_PER_PLAYER);
    });

    it("has no deck construction issue and no unsupported card", () => {
      expect(validateDeck(deck)).toEqual([]);
      expect(unsupportedCards(deck)).toEqual([]);
    });

    it("resolves every name in the catalog and in toCardDefinition", () => {
      for (const name of distinctNames(deck)) {
        const card = findCatalogCard(name);
        expect(card, name).toBeDefined();
        const definition = toCardDefinition(card!);
        expect(definition.name).toBe(name);
        expect(definition.id).toBe(cardIdOf(name));
      }
    });

    it("puts each card in a slot of its type", () => {
      expect(typeOf(deck.legend)).toBe("legend");
      expect(typeOf(deck.champion)).toBe("unit");
      expect(findCatalogCard(deck.champion)?.supertype).toBe("champion");
      for (const { name } of deck.mainDeck)
        expect(["unit", "gear", "spell"]).toContain(typeOf(name));
      for (const { name } of deck.sideboard ?? [])
        expect(["unit", "gear", "spell"]).toContain(typeOf(name));
      for (const { name } of deck.runes) expect(typeOf(name)).toBe("rune");
      for (const name of deck.battlefields) expect(typeOf(name)).toBe("battlefield");
    });

    it("keeps the Chosen Champion out of the 39 mainDeck entries", () => {
      const config = tournamentDeckConfig(deck);
      expect(config).toEqual(tournamentDeckConfig({ ...deck, sideboard: undefined }));
      expect(config.champion).toBe(cardIdOf(deck.champion));
      expect(config.mainDeck).toHaveLength(MAIN_DECK_SIZE - 1);
      expect(config.runeDeck).toHaveLength(RUNE_DECK_SIZE);
      expect(config.battlefields).toEqual(deck.battlefields.map(cardIdOf));
    });

    it("starts a legal match with definitions for every card", () => {
      const defs = tournamentDeckDefinitions(deck);
      const names = new Set(distinctNames(deck));
      const cardIds = Object.keys(defs).filter((id) => !id.startsWith("token:"));
      expect(cardIds.sort()).toEqual([...names].map(cardIdOf).sort());
      const tokens = Object.keys(defs).filter((id) => id.startsWith("token:"));
      expect(tokens.sort()).toEqual(Object.keys(TOKEN_DEFINITIONS).sort());

      const config = tournamentDeckConfig(deck);
      const state = createGame(
        { seed: 7, mode: "duel", players: { p1: config, p2: config } },
        defs,
      );
      expect(state.turn.phase).toBe("mulligan");
      for (const seat of SEATS) {
        const zones = state.players[seat];
        expect(zones.hand).toHaveLength(OPENING_HAND_SIZE);
        expect(zones.mainDeck).toHaveLength(MAIN_DECK_SIZE - 1 - OPENING_HAND_SIZE);
        expect(zones.runeDeck).toHaveLength(RUNE_DECK_SIZE);
        expect(zones.legendZone).toHaveLength(1);
        expect(zones.championZone).toHaveLength(1);
      }
      expect(() => assertConservation(state)).not.toThrow();
    });
  });

  it("looks a deck up by id", () => {
    expect(findTournamentDeck("azir-emperor-of-the-sands")?.legend).toBe(
      "Azir - Emperor of the Sands",
    );
    expect(findTournamentDeck("annie")).toBeUndefined();
  });
});
