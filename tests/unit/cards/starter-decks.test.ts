import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  STARTER_DECKS,
  cardIdOf,
  findCatalogCard,
  starterConfig,
  starterDefinitionMap,
  starterDeckConfig,
  toCardDefinition,
  type StarterDeck,
} from "@/lib/sim/cards";
import {
  DUEL_BATTLEFIELDS_PER_PLAYER,
  OPENING_HAND_SIZE,
  RUNE_DECK_SIZE,
  SEATS,
  assertConservation,
  createGame,
  type CardType,
} from "@/lib/sim/engine";
import { forbidNetwork } from "./no-network";

forbidNetwork();

const MAIN_DECK_SIZE = 40;
const total = (entries: StarterDeck["mainDeck"]) => entries.reduce((sum, e) => sum + e.count, 0);

/** Every distinct canonical name a starter uses, legend and battlefields included. */
function distinctNames(deck: StarterDeck): string[] {
  return [
    deck.legend,
    deck.champion,
    ...deck.mainDeck.map((entry) => entry.name),
    ...deck.runes.map((entry) => entry.name),
    ...deck.battlefields,
  ];
}

function typeOf(name: string): CardType {
  const card = findCatalogCard(name);
  if (card === undefined) throw new Error(`${name} is not in the catalog`);
  return toCardDefinition(card).type;
}

describe("STARTER_DECKS", () => {
  it("has the Annie and Garen starters", () => {
    expect(STARTER_DECKS.map((deck) => deck.id)).toEqual(["annie", "garen"]);
  });

  describe.each(STARTER_DECKS.map((deck) => [deck.name, deck] as const))("%s", (_, deck) => {
    it("has 40 main deck cards, 12 runes and 3 battlefields", () => {
      expect(total(deck.mainDeck)).toBe(MAIN_DECK_SIZE);
      expect(total(deck.runes)).toBe(RUNE_DECK_SIZE);
      expect(deck.battlefields).toHaveLength(DUEL_BATTLEFIELDS_PER_PLAYER);
      expect(new Set(deck.battlefields).size).toBe(DUEL_BATTLEFIELDS_PER_PLAYER);
    });

    it("lists each name once per slot, with a positive count", () => {
      for (const entries of [deck.mainDeck, deck.runes]) {
        expect(new Set(entries.map((entry) => entry.name)).size).toBe(entries.length);
        for (const entry of entries) expect(entry.count).toBeGreaterThan(0);
      }
    });

    it("resolves every name in the catalog and in toCardDefinition", () => {
      for (const name of distinctNames(deck)) {
        const card = findCatalogCard(name);
        expect(card, name).toBeDefined();
        const definition = toCardDefinition(card!);
        expect(definition.name).toBe(name);
        expect(definition.id).toBe(cardIdOf(name));
        expect(definition.powerCost).toHaveLength(card!.powerCount);
      }
    });

    it("puts each card in a slot of its type", () => {
      expect(typeOf(deck.legend)).toBe("legend");
      expect(typeOf(deck.champion)).toBe("unit");
      expect(findCatalogCard(deck.champion)?.supertype).toBe("champion");
      for (const { name } of deck.mainDeck)
        expect(["unit", "gear", "spell"]).toContain(typeOf(name));
      for (const { name } of deck.runes) expect(typeOf(name)).toBe("rune");
      for (const name of deck.battlefields) expect(typeOf(name)).toBe("battlefield");
    });

    it("keeps the Chosen Champion out of the main deck count", () => {
      const config = starterDeckConfig(deck);
      expect(config.champion).toBe(cardIdOf(deck.champion));
      expect(config.mainDeck).toHaveLength(MAIN_DECK_SIZE);
      expect(config.runeDeck).toHaveLength(RUNE_DECK_SIZE);
      expect(config.battlefields).toEqual(deck.battlefields.map(cardIdOf));
    });

    it("chooses a champion that shares the legend's champion tag", () => {
      const legendTags = findCatalogCard(deck.legend)!.tags;
      const championTags = findCatalogCard(deck.champion)!.tags;
      expect(legendTags.some((tag) => championTags.includes(tag))).toBe(true);
    });
  });
});

describe("starterConfig", () => {
  it("is accepted by createGame and reaches the mulligan", () => {
    const state = createGame(starterConfig(7), starterDefinitionMap());
    expect(state.turn.phase).toBe("mulligan");
    expect(state.turn.mulliganSeat).toBe(state.turn.firstPlayer);
    for (const seat of SEATS) {
      const zones = state.players[seat];
      expect(zones.hand).toHaveLength(OPENING_HAND_SIZE);
      expect(zones.mainDeck).toHaveLength(MAIN_DECK_SIZE - OPENING_HAND_SIZE);
      expect(zones.runeDeck).toHaveLength(RUNE_DECK_SIZE);
      expect(zones.legendZone).toHaveLength(1);
      expect(zones.championZone).toHaveLength(1);
    }
    expect(() => assertConservation(state)).not.toThrow();
  });

  it("seats Annie as p1 and Garen as p2", () => {
    const config = starterConfig(1);
    expect(config.seed).toBe(1);
    expect(config.players.p1.legend).toBe(cardIdOf("Annie - Dark Child"));
    expect(config.players.p2.legend).toBe(cardIdOf("Garen - Might of Demacia"));
  });

  it("is deterministic for a seed", () => {
    expect(createGame(starterConfig(42), starterDefinitionMap())).toEqual(
      createGame(starterConfig(42), starterDefinitionMap()),
    );
  });
});

describe("starterDefinitionMap", () => {
  it("has one definition per distinct card of both starters, keyed by id", () => {
    const defs = starterDefinitionMap();
    const names = new Set(STARTER_DECKS.flatMap(distinctNames));
    expect(Object.keys(defs).sort()).toEqual([...names].map(cardIdOf).sort());
    for (const [id, def] of Object.entries(defs)) expect(def.id).toBe(id);
  });
});

describe("docs/starter-decks.md", () => {
  const doc = readFileSync(path.resolve(__dirname, "../../../docs/starter-decks.md"), "utf8");
  /** Matrix rows: `| Card name | type | ... |`, keyed by the first cell. */
  const rows = new Map(
    doc
      .split("\n")
      .filter(
        (line) => line.startsWith("| ") && !line.startsWith("| Carta") && !/^\|[-\s|]+$/.test(line),
      )
      .map((line) => [line.split("|")[1]!.trim(), line] as const),
  );

  it("has a matrix row for every distinct card of both starters", () => {
    const names = new Set(STARTER_DECKS.flatMap(distinctNames));
    const missing = [...names].filter((name) => !rows.has(name));
    expect(missing).toEqual([]);
  });

  it("gives every row an F3 issue or the 'sem texto' mark", () => {
    const names = new Set(STARTER_DECKS.flatMap(distinctNames));
    for (const name of names) {
      const row = rows.get(name)!;
      const f3 = [...row.matchAll(/#(\d+)/g)]
        .map((m) => Number(m[1]))
        .filter((n) => n >= 40 && n <= 71);
      expect(f3.length > 0 || row.includes("sem texto"), name).toBe(true);
    }
  });

  it("derives each F4 group's dependencies from the matrix, plus the harness (#70)", () => {
    const cells = (line: string) => line.split("|").map((cell) => cell.trim());
    const issues = (cell: string) => [...cell.matchAll(/#(\d+)/g)].map((m) => Number(m[1]));
    const expected = new Map<number, Set<number>>();
    for (const line of rows.values()) {
      const row = cells(line);
      if (row.length < 9) continue; // only the matrix has 8 columns
      const [group] = issues(row[7]!);
      if (group === undefined) continue;
      const deps = expected.get(group) ?? new Set([70]);
      for (const issue of issues(row[6]!)) deps.add(issue);
      expected.set(group, deps);
    }
    expect([...expected.keys()].sort()).toEqual([100, 101, 102, 103, 104, 105]);
    for (const [group, deps] of expected) {
      const line = rows.get(`#${group}`);
      expect(line, `#${group}`).toBeDefined();
      expect(issues(cells(line!)[2]!).sort(), `#${group}`).toEqual([...deps].sort());
    }
  });
});
