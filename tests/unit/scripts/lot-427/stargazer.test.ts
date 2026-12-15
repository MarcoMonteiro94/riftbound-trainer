import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, legalIntents } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  free,
  handToTrash,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
} from "./helpers";

const stargazer = free("Stargazer");
const upFromTheDeep = def("Up from the Deep");
const deathMark = def("Death Mark");
const poro = free("Daring Poro");
const defs = defsOf(stargazer, upFromTheDeep, deathMark, poro);

describe("Stargazer: spells with [Flow] you play from your trash cost 2 Energy less, to a minimum of 1.", () => {
  it("is registered with the player-scoped Flow-from-trash discount", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Stargazer")).toBe(true);
    expect(CARD_SCRIPTS["Stargazer"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: {
            kind: "modifyCost",
            onlyCards: {
              type: "spell",
              zone: "chain",
              keyword: "flow",
              playedFrom: "trash",
            },
            discount: { amount: 2, min: 1 },
          },
        },
      ],
    });
  });

  it("discounts a Flow spell played from the trash by 2 (3 -> 1)", () => {
    const game = makeGame(
      {
        p1: { base: [stargazer.id], hand: [upFromTheDeep.id], mainDeck: [] },
        p2: { mainDeck: [] },
      },
      defs,
    );
    const [card] = namedIn(game, "p1", "hand", upFromTheDeep.id);
    const inTrash = handToTrash(game, card!, "p1");
    game.edit((draft) => {
      draft.runePools.p1.energy = 3;
    });
    game.apply({ type: "playCard", seat: "p1", cardId: inTrash });
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(2);
    expect(namedIn(game, "p1", "banishment", upFromTheDeep.id)).toHaveLength(1);
  });

  it("never reduces the Flow cost below 1 Energy (1 -> 1, not 0)", () => {
    const game = makeGame(
      {
        p1: {
          base: [stargazer.id],
          hand: [deathMark.id],
          mainDeck: [poro.id, poro.id, poro.id],
        },
        p2: { mainDeck: [poro.id] },
      },
      defs,
    );
    const [card] = namedIn(game, "p1", "hand", deathMark.id);
    const inTrash = handToTrash(game, card!, "p1");
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.universal = 2;
    });
    game.apply({ type: "playCard", seat: "p1", cardId: inTrash });
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.universal).toBe(0);
    expect(namedIn(game, "p1", "banishment", deathMark.id)).toHaveLength(1);
  });

  it("does not discount the same Flow spell played from the hand", () => {
    const game = makeGame(
      {
        p1: { base: [stargazer.id], hand: [upFromTheDeep.id], mainDeck: [] },
        p2: { mainDeck: [] },
      },
      defs,
    );
    const [card] = namedIn(game, "p1", "hand", upFromTheDeep.id);
    game.edit((draft) => {
      draft.runePools.p1.energy = 3;
    });
    game.apply({ type: "playCard", seat: "p1", cardId: card! });
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(namedIn(game, "p1", "trash", upFromTheDeep.id)).toHaveLength(1);
  });

  it("does not discount Flow spells without Stargazer on the board", () => {
    const game = makeGame(
      { p1: { hand: [deathMark.id], mainDeck: [poro.id, poro.id, poro.id] }, p2: {} },
      defs,
    );
    const [card] = namedIn(game, "p1", "hand", deathMark.id);
    const inTrash = handToTrash(game, card!, "p1");
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.universal = 2;
    });
    game.apply({ type: "playCard", seat: "p1", cardId: inTrash });
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("rejects a Flow play that still lacks its flow cost", () => {
    const game = makeGame(
      { p1: { base: [stargazer.id], hand: [upFromTheDeep.id], mainDeck: [] }, p2: {} },
      defs,
    );
    const [card] = namedIn(game, "p1", "hand", upFromTheDeep.id);
    const inTrash = handToTrash(game, card!, "p1");
    expect(
      rejectionOf(() => game.apply({ type: "playCard", seat: "p1", cardId: inTrash })).code,
    ).toBe("cannot_pay_cost");
  });

  it("offers the discounted Flow play in legalIntents only with Stargazer on the board", () => {
    const withStargazer = makeGame(
      { p1: { base: [stargazer.id], hand: [upFromTheDeep.id], mainDeck: [] }, p2: {} },
      defs,
    );
    const [card] = namedIn(withStargazer, "p1", "hand", upFromTheDeep.id);
    const inTrash = handToTrash(withStargazer, card!, "p1");
    withStargazer.edit((draft) => {
      draft.runePools.p1.energy = 1;
    });
    const offered = legalIntents(withStargazer.state, "p1", withStargazer.defs).some(
      (intent) => intent.type === "playCard" && intent.cardId === inTrash,
    );
    expect(offered).toBe(true);

    const without = makeGame({ p1: { hand: [upFromTheDeep.id], mainDeck: [] }, p2: {} }, defs);
    const [plain] = namedIn(without, "p1", "hand", upFromTheDeep.id);
    const plainTrash = handToTrash(without, plain!, "p1");
    without.edit((draft) => {
      draft.runePools.p1.energy = 1;
    });
    const offeredWithout = legalIntents(without.state, "p1", without.defs, DEFAULT_RULES).some(
      (intent) => intent.type === "playCard" && intent.cardId === plainTrash,
    );
    expect(offeredWithout).toBe(false);
  });
});
