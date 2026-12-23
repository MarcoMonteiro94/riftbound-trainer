import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, handToTrash, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const deathMark = free("Death Mark");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const gust = free("Gust");
const defs = defsOf(deathMark, sergeant, poro, gust);
const providers = DEFAULT_RULES.effectProviders;

describe("Death Mark: [Burn 3]. Play a 0 Might Shadow Clone token. [Flow] [1][rainbow][rainbow].", () => {
  it("is registered with Flow, Burn 3 and the Shadow Clone token", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Death Mark")).toBe(true);
    expect(CARD_SCRIPTS["Death Mark"]!.keywords).toEqual([
      { id: "flow", value: { energy: 1, power: ["A", "A"] } },
    ]);
    expect(CARD_SCRIPTS["Death Mark"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "burn", amount: 3 },
        { kind: "playToken", token: "Shadow Clone", count: 1, location: "chosen" },
      ],
    });
  });

  it("burns 3 and plays a 0 Might Shadow Clone token to your base", () => {
    const game = makeGame(
      {
        p1: {
          hand: [deathMark.id],
          mainDeck: [gust.id, sergeant.id, poro.id, gust.id, gust.id],
        },
        p2: {},
      },
      defs,
    );
    game.play(deathMark.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(1);
    expect(game.state.players.p1.mainDeck).toHaveLength(2);
    const [clone] = namedIn(game, "p1", "base", "token:Shadow Clone");
    expect(clone).toBeDefined();
    expect(game.state.cards[clone!]).toMatchObject({ token: true, controller: "p1" });
    expect(getMight(game.state, game.defs, clone!, providers)).toBe(0);
  });

  it("plays from the trash for its Flow cost and is banished", () => {
    const game = makeGame(
      {
        p1: {
          hand: [deathMark.id],
          mainDeck: Array<string>(6).fill(gust.id),
          runeDeck: [],
        },
        p2: {},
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
    expect(namedIn(game, "p1", "trash", gust.id)).toHaveLength(3);
    expect(namedIn(game, "p1", "base", "token:Shadow Clone")).toHaveLength(1);
  });

  it("rejects the Flow play without enough rainbow power", () => {
    const game = makeGame(
      { p1: { hand: [deathMark.id], mainDeck: Array<string>(6).fill(gust.id) }, p2: {} },
      defs,
    );
    const [card] = namedIn(game, "p1", "hand", deathMark.id);
    const inTrash = handToTrash(game, card!, "p1");
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.universal = 1;
    });
    expect(
      rejectionOf(() => game.apply({ type: "playCard", seat: "p1", cardId: inTrash })).code,
    ).toBe("cannot_pay_cost");
    expect(namedIn(game, "p1", "trash", deathMark.id)).toHaveLength(1);
  });
});
