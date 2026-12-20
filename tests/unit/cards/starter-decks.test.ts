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
import { TOKEN_DEFINITIONS } from "@/lib/sim/cards/tokens";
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
    expect(state.turn.mulliganPending).toEqual({ p1: true, p2: true });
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
    const cardIds = Object.keys(defs).filter((id) => !id.startsWith("token:"));
    expect(cardIds.sort()).toEqual([...names].map(cardIdOf).sort());
    for (const [id, def] of Object.entries(defs)) expect(def.id).toBe(id);
  });

  it("also has the token definitions, which are not deck entries (#199)", () => {
    const tokens = Object.keys(starterDefinitionMap()).filter((id) => id.startsWith("token:"));
    expect(tokens.sort()).toEqual(Object.keys(TOKEN_DEFINITIONS).sort());
  });
});

describe("docs/starter-decks.md", () => {
  const doc = readFileSync(path.resolve(__dirname, "../../../docs/starter-decks.md"), "utf8");
  const lines = doc.split("\n");
  const cells = (line: string) =>
    line
      .split("|")
      .slice(1, -1)
      .map((cell) => cell.trim());
  const issues = (cell: string) =>
    [...cell.matchAll(/#(\d+)/g)].map((m) => Number(m[1])).sort((a, b) => a - b);
  const tableRows = (columns: number) =>
    lines
      .filter((line) => line.startsWith("| ") && !/^\|[-\s|:]+$/.test(line))
      .map(cells)
      .filter((row) => row.length === columns)
      .slice(1); // header

  // Matrix: Carta | Deck | Tipo | Texto | Mecânicas | Issues F3 | Grupo F4 | Main atual
  const matrix = tableRows(8);
  const names = new Set(STARTER_DECKS.flatMap(distinctNames));

  it("has exactly one matrix row per distinct card of both starters, plus the Recruit token", () => {
    expect(matrix.map((row) => row[0]).sort()).toEqual([...names, "Recruit (token)"].sort());
  });

  it("gives every row an F3 issue or the 'sem texto' mark in its Issues F3 column", () => {
    for (const row of matrix) {
      expect(issues(row[5]!).length > 0 || row[5] === "sem texto", row[0]).toBe(true);
    }
  });

  it("marks a card as working on main exactly when all its F3 issues are merged", () => {
    const mergedLine = lines.find((line) => line.startsWith("- **Na main**:"));
    expect(mergedLine).toBeDefined();
    const merged = new Set(issues(mergedLine!));
    for (const row of matrix) {
      const ready = issues(row[5]!).every((issue) => merged.has(issue));
      expect(row[7], row[0]).toBe(ready ? "✅" : "⏳");
    }
  });

  it("lists each deck's quantities as in STARTER_DECKS", () => {
    for (const deck of STARTER_DECKS) {
      const start = lines.findIndex((line) => line.startsWith(`### ${deck.name}`));
      expect(start, deck.name).toBeGreaterThan(-1);
      const end = lines.findIndex((line, index) => index > start && line.startsWith("#"));
      const section = lines.slice(start, end);
      const listed = section
        .filter((line) => /^\|\s+\d+ \|/.test(line))
        .map(cells)
        .map(([count, name]) => ({ name: name!, count: Number(count) }));
      expect(listed, deck.name).toEqual(deck.mainDeck.map(({ name, count }) => ({ name, count })));
      expect(section.join("\n")).toContain(`Chosen Champion: ${deck.champion}`);
      expect(section.join("\n")).toContain(`Legend: ${deck.legend}`);
      expect(section.join("\n")).toContain(
        `Battlefields: ${deck.battlefields[0]} (impresso), ${deck.battlefields.slice(1).join(", ")}`,
      );
    }
  });

  it("derives each F4 group's dependencies from the matrix, plus the harness (#70)", () => {
    const expected = new Map<number, Set<number>>();
    for (const row of matrix) {
      const [group] = issues(row[6]!);
      if (group === undefined) continue;
      const deps = expected.get(group) ?? new Set([70]);
      for (const issue of issues(row[5]!)) deps.add(issue);
      expected.set(group, deps);
    }
    expect([...expected.keys()].sort((a, b) => a - b)).toEqual([100, 101, 102, 103, 104, 105]);
    const depsTable = new Map(tableRows(2).map((row) => [row[0]!, row[1]!] as const));
    for (const [group, deps] of expected) {
      const listed = depsTable.get(`#${group}`);
      expect(listed, `#${group}`).toBeDefined();
      expect(issues(listed!), `#${group}`).toEqual([...deps].sort((a, b) => a - b));
    }
  });
});
