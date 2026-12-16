import { describe, expect, it } from "vitest";
import { moveCard } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  field,
  free,
  makeGame,
  mightOf,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  setPool,
  settle,
  type Game,
} from "./helpers";

const shadow = free("Shadow Dash");
const realShadow = def("Shadow Dash");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(shadow, sergeant);
const flowDefs = defsOf(realShadow, sergeant);

function cast(game: Game) {
  game.play(shadow.id);
  settle(game);
  if (game.state.pendingDecision?.kind === "chooseLocation") {
    game.decide(field(game, 0).card);
  }
  resolveAll(game);
}

describe("Shadow Dash: Move an enemy unit to a battlefield where you have units; if you have exactly two there, +1 Might each. [Flow] [5][A][A].", () => {
  it("is registered with the choose-enemy filtered Move and Flow cost", () => {
    expect(CARD_SCRIPTS["Shadow Dash"]!.keywords).toEqual([
      { id: "flow", value: { energy: 5, power: ["A", "A"] } },
    ]);
    expect(CARD_SCRIPTS["Shadow Dash"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit", controller: "enemy" } },
        {
          kind: "move",
          to: "chosen",
          filter: { type: "battlefield", occupiedByUnits: "friendly" },
        },
        { kind: "if", then: { kind: "giveMight", amount: 1 } },
      ],
    });
  });

  it("moves the enemy unit and gives +1 Might to the two friendly units there", () => {
    const game = makeGame(
      {
        p1: { hand: [shadow.id], base: [sergeant.id, sergeant.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [mineA, mineB] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p1", [mineA!, mineB!]);
    cast(game);
    expect(field(game, 0).units).toContain(enemy);
    expect(mightOf(game, mineA!)).toBe(4 + 1);
    expect(mightOf(game, mineB!)).toBe(4 + 1);
    expect(mightOf(game, enemy!)).toBe(4);
  });

  it("does not give Might when you have one or three units there", () => {
    for (const count of [1, 3]) {
      const game = makeGame(
        {
          p1: {
            hand: [shadow.id],
            base: Array<string>(count).fill(sergeant.id),
          },
          p2: { base: [sergeant.id] },
        },
        defs,
      );
      const mine = namedIn(game, "p1", "base", sergeant.id);
      const [enemy] = namedIn(game, "p2", "base", sergeant.id);
      placeAt(game, 0, "p1", mine);
      cast(game);
      expect(field(game, 0).units).toContain(enemy);
      for (const id of mine) expect(mightOf(game, id)).toBe(4);
    }
  });

  it("still needs an enemy unit target but does nothing without a battlefield where you have units", () => {
    const noEnemy = makeGame({ p1: { hand: [shadow.id], base: [sergeant.id] } }, defs);
    const [mine] = namedIn(noEnemy, "p1", "base", sergeant.id);
    placeAt(noEnemy, 0, "p1", [mine!]);
    expect(rejectionOf(() => noEnemy.play(shadow.id)).code).toBe("no_legal_targets");

    const noField = makeGame(
      {
        p1: { hand: [shadow.id], base: [sergeant.id, sergeant.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const mineAtBase = namedIn(noField, "p1", "base", sergeant.id);
    const [enemy] = namedIn(noField, "p2", "base", sergeant.id);
    noField.play(shadow.id);
    resolveAll(noField);
    expect(noField.state.players.p2.base).toContain(enemy);
    for (const id of mineAtBase) expect(mightOf(noField, id)).toBe(4);
  });

  it("is playable from the trash for Flow [5][A][A] and is banished afterwards", () => {
    const game = makeGame(
      {
        p1: { hand: [realShadow.id], base: [sergeant.id] },
        p2: { base: [sergeant.id] },
      },
      flowDefs,
    );
    const [spell] = namedIn(game, "p1", "hand", realShadow.id);
    const [mine] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p1", [mine!]);
    let moved = spell!;
    game.edit((draft) => {
      moved = moveCard(draft, spell!, { zone: "trash", seat: "p1" });
      draft.runePools.p1.universal = 2;
    });
    setPool(game, 5);
    game.apply({ type: "playCard", seat: "p1", cardId: moved });
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.universal).toBe(0);
    expect(namedIn(game, "p1", "banishment", realShadow.id)).toHaveLength(1);
    expect(field(game, 0).units).toContain(enemy);
  });
});
