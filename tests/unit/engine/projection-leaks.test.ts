import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  applyIntent,
  createGame,
  drawCards,
  isHandle,
  projectState,
  SEATS,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameConfigInput,
  type GameState,
  type Seat,
} from "@/lib/sim/engine";
import { produce } from "immer";
import { makeState } from "./fixtures";

/* Issue #16: hidden ids must not leak through instance ids, nextInstance or text. */

const MAIN_SIZE = 40;
const RUNE_SIZE = 12;

function def(id: string, type: CardDefinition["type"]): CardDefinition {
  return { id, name: id, type, domains: [], energyCost: 0, powerCost: [], tags: [] };
}

const DEFS: CardDefinitionMap = Object.fromEntries(
  SEATS.flatMap((seat) => [
    def(`${seat}-legend`, "legend"),
    def(`${seat}-champion`, "unit"),
    ...Array.from({ length: MAIN_SIZE }, (_, i) => def(`${seat}-m${i}`, "unit")),
    ...Array.from({ length: RUNE_SIZE }, (_, i) => def(`${seat}-r${i}`, "rune")),
    ...[0, 1, 2].map((i) => def(`${seat}-bf${i}`, "battlefield")),
  ]).map((d) => [d.id, d]),
);

function config(seed: number): GameConfigInput {
  const deck = (seat: Seat) => ({
    legend: `${seat}-legend`,
    champion: `${seat}-champion`,
    mainDeck: Array.from({ length: MAIN_SIZE }, (_, i) => `${seat}-m${i}`),
    runeDeck: Array.from({ length: RUNE_SIZE }, (_, i) => `${seat}-r${i}`),
    battlefields: [0, 1, 2].map((i) => `${seat}-bf${i}`),
  });
  return { seed, mode: "duel", players: { p1: deck("p1"), p2: deck("p2") } };
}

const num = (cid: string) => Number(cid.slice(1));
const SEEDS = Array.from({ length: 200 }, (_, seed) => seed);

function withDeck(
  state: GameState,
  seat: Seat,
  zone: "mainDeck" | "runeDeck",
  ids: CardInstanceId[],
) {
  return {
    ...state,
    players: { ...state.players, [seat]: { ...state.players[seat], [zone]: ids } },
  };
}

describe("createGame: instance ids carry no deck order", () => {
  it.each(["mainDeck", "runeDeck"] as const)("the %s ids are not minted in deck order", (zone) => {
    let ascending = 0;
    const topIsSmallest = new Set<number>();
    for (const seed of SEEDS) {
      const state = createGame(config(seed), DEFS);
      for (const seat of SEATS) {
        const ids = state.players[seat][zone].map(num);
        if (ids.every((n, i) => i === 0 || ids[i - 1]! < n)) ascending += 1;
        topIsSmallest.add(ids.indexOf(Math.min(...ids)));
      }
    }
    // Ids minted in deck order would make every deck ascending; a random
    // assignment almost never is, and puts the smallest id anywhere.
    expect(ascending).toBe(0);
    expect(topIsSmallest.size).toBeGreaterThan(zone === "mainDeck" ? 20 : 8);
  });

  it("does not tie an id to the decklist either", () => {
    const smallest = new Set<string>();
    for (const seed of SEEDS) {
      const state = createGame(config(seed), DEFS);
      const ids = [...state.players.p2.mainDeck].sort((a, b) => num(a) - num(b));
      smallest.add(state.cards[ids[0]!]!.defId);
    }
    expect(smallest.size).toBeGreaterThan(20);
  });

  it("still mints unique ids below nextInstance, deterministically", () => {
    const state = createGame(config(3), DEFS);
    const ids = Object.keys(state.cards).map(num);
    expect(new Set(ids).size).toBe(ids.length);
    expect(Math.max(...ids)).toBeLessThan(state.nextInstance);
    expect(createGame(config(3), DEFS)).toEqual(state);
  });

  it.each(SEATS)("gives %s the same view whatever order both decks are in", (viewer) => {
    for (const seed of [0, 1, 2, 3]) {
      const state = createGame(config(seed), DEFS);
      const reference = JSON.stringify(projectState(state, viewer));
      let other: GameState = state;
      for (const seat of SEATS) {
        for (const zone of ["mainDeck", "runeDeck"] as const) {
          other = withDeck(other, seat, zone, [...state.players[seat][zone]].reverse());
        }
      }
      expect(JSON.stringify(projectState(other, viewer))).toBe(reference);

      // No id of a card still in a deck shows up anywhere in the view.
      const text = JSON.stringify(projectState(state, viewer));
      for (const seat of SEATS) {
        for (const cid of [...state.players[seat].mainDeck, ...state.players[seat].runeDeck]) {
          expect(text).not.toMatch(new RegExp(`\\b${cid}\\b`));
        }
      }
    }
  });

  it("keeps the view free of deck ids after a mulligan recycles cards", () => {
    let state = createGame(config(5), DEFS);
    state = applyIntent(
      state,
      { type: "mulligan", seat: "p1", cardIds: state.players.p1.hand.slice(0, 2) },
      DEFS,
    ).state;
    state = applyIntent(state, { type: "mulligan", seat: "p2", cardIds: [] }, DEFS).state;
    for (const viewer of SEATS) {
      const text = JSON.stringify(projectState(state, viewer));
      for (const owner of SEATS) {
        for (const cid of state.players[owner].mainDeck) {
          expect(text).not.toMatch(new RegExp(`\\b${cid}\\b`));
        }
      }
    }
  });
});

describe("projectState: nextInstance", () => {
  it.each(SEATS)("is neutral in %s's view", (viewer) => {
    const state = makeState();
    expect(projectState(state, viewer).nextInstance).toBe(0);
    const later = { ...state, nextInstance: state.nextInstance + 17 };
    expect(projectState(later, viewer)).toEqual(projectState(state, viewer));
  });
});

describe("projectState: ids inside text", () => {
  const state = makeState();
  const hidden = state.players.p2.hand[0]!; // c7
  const deck = state.players.p1.mainDeck[0]!; // c1, secret to everyone
  const visible = state.players.p1.base[0]!; // c5
  const withLog = {
    ...state,
    log: [
      `p2 drew ${hidden}`,
      `${visible} attacks; ${deck} stays on top`,
      `ref ${hidden},${hidden}.`,
      `${hidden}0 and x${hidden} are other tokens`,
      `${hidden}_target, ${hidden}Damage`,
      `retired c999 and c999`,
    ],
    stale: "c999",
    notes: { [`moved ${hidden} to hand`]: hidden },
  } as GameState & { log: string[]; notes: Record<string, string>; stale: string };

  it("relabels hidden ids inside strings and keys, keeping visible ones", () => {
    const view = projectState(withLog, "p1") as typeof withLog;
    const label = view.notes[Object.keys(view.notes)[0]!]!;
    expect(isHandle(label)).toBe(true);
    expect(view.log[0]).toBe(`p2 drew ${label}`);
    expect(view.log[1]).toMatch(
      new RegExp(`^${visible} attacks; \\?p1:mainDeck:\\d+ stays on top$`),
    );
    expect(view.log[2]).toBe(`ref ${label},${label}.`);
    // `c70` is no card of the match: retired, so scrubbed. `xc7` is not an id token.
    expect(view.log[3]).toBe(`? and x${hidden} are other tokens`);
    expect(view.log[4]).toBe(`${label}_target, ${label}Damage`);
    expect(view.log[5]).toBe("retired ? and ?");
    expect(view.stale).toBe("?");
    expect(Object.keys(view.notes)).toEqual([`moved ${label} to hand`]);
    for (const line of [...view.log.slice(0, 3), ...Object.keys(view.notes)]) {
      expect(line).not.toMatch(new RegExp(`\\b(${hidden}|${deck})\\b`));
    }
  });

  it("leaves the owner's own hidden-from-opponent ids readable", () => {
    const view = projectState(withLog, "p2") as typeof withLog;
    expect(view.log[0]).toBe(`p2 drew ${hidden}`);
    // The deck stays secret to its owner's opponent and to its owner.
    expect(view.log[1]).not.toContain(deck);
  });
});

describe("projectState: ids inside text, from a real game", () => {
  it("never links an id quoted in text to the card's deck position", () => {
    for (const seed of [0, 1, 2]) {
      const state = createGame(config(seed), DEFS);
      const deck = state.players.p2.mainDeck;
      const quote = (ids: readonly CardInstanceId[], from: GameState = state) => {
        const logged = { ...from, log: [`p2 deck: ${ids.join(" ")}`] } as GameState & {
          log: string[];
        };
        return (projectState(logged, "p1") as typeof logged).log[0];
      };
      // Labels follow the order the text names cards in, not where they sit.
      const expected = "p2 deck: ?p2:mainDeck:0 ?p2:mainDeck:1 ?p2:mainDeck:2";
      expect(quote(deck.slice(0, 3))).toBe(expected);
      expect(quote([deck[10]!, deck[0]!, deck.at(-1)!])).toBe(expected);

      // Once p2 draws them, the old ids are retired and scrubbed.
      const drawn = produce(state, (draft) => {
        drawCards(draft, "p2", 3, DEFAULT_RULES);
      });
      expect(quote(deck.slice(0, 3), drawn)).toBe("p2 deck: ? ? ?");
    }
  });

  it("relabels a facedown card named in text for the opponent only", () => {
    const base = makeState();
    const facedown = base.players.p2.hand[0]!;
    const state = {
      ...base,
      players: { ...base.players, p2: { ...base.players.p2, hand: [] } },
      battlefields: [{ ...base.battlefields[0]!, facedown }],
      cards: { ...base.cards, [facedown]: { ...base.cards[facedown]!, controller: "p2" } },
      log: [`p2 hid ${facedown}`],
    } as GameState & { log: string[] };
    expect((projectState(state, "p1") as typeof state).log[0]).toBe("p2 hid ?p2:facedown.0:0");
    expect((projectState(state, "p2") as typeof state).log[0]).toBe(`p2 hid ${facedown}`);
  });
});
