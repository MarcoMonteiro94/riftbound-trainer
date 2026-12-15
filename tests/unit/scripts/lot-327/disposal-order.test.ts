import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  opponentsTurn,
  rejectionOf,
  resolveAll,
  settle,
  toTrash,
  type Game,
} from "./helpers";

const order = free("Disposal Order");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(order, sergeant, gust);

function cast(game: Game, mode: "0" | "1") {
  game.play(order.id);
  expect(game.state.pendingDecision).toMatchObject({ kind: "chooseMode", seat: "p1" });
  game.decide([mode]);
}

describe("Disposal Order: [Reaction]. Choose one — up to 3 cards from opponents' trashes recycle, or draw 1.", () => {
  it("is registered with the two modes and the printed Reaction timing", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Disposal Order")).toBe(true);
    expect(CARD_SCRIPTS["Disposal Order"]!.effect).toMatchObject({
      kind: "chooseMode",
      count: 1,
      modes: [
        {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { zone: "trash", controller: "enemy" },
              count: { upTo: 3 },
              bind: "cards",
            },
            { kind: "recycle", target: { bound: "cards" } },
          ],
        },
        { kind: "draw", amount: 1 },
      ],
    });
    expect(def("Disposal Order").keywords).toContainEqual({ id: "reaction" });
  });

  it("mode 0 offers only opponents' trash cards, up to 3, and their owners recycle them", () => {
    const game = makeGame(
      {
        p1: { hand: [order.id], base: [sergeant.id, gust.id] },
        p2: { base: [sergeant.id, gust.id, gust.id, gust.id], mainDeck: [gust.id] },
      },
      defs,
    );
    const [ownTrash] = [toTrash(game, namedIn(game, "p1", "base", sergeant.id)[0]!, "p1")];
    const enemyTrash = namedIn(game, "p2", "base", sergeant.id).map((id) =>
      toTrash(game, id, "p2"),
    );
    const enemySpells = namedIn(game, "p2", "base", gust.id).map((id) => toTrash(game, id, "p2"));
    const allEnemy = [...enemyTrash, ...enemySpells];
    cast(game, "0");
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      seat: "p1",
      params: { min: 0, max: 3 },
    });
    const options = game.state.pendingDecision!.options as readonly string[];
    expect([...options].sort()).toEqual([...allEnemy].sort());
    expect(options).not.toContain(ownTrash);
    game.decide(allEnemy.slice(0, 2));
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "orderItems", seat: "p2" });
    game.decide([...(game.state.pendingDecision!.options as readonly string[])]);
    resolveAll(game);
    expect(namedIn(game, "p2", "trash", sergeant.id)).toHaveLength(0);
    expect(namedIn(game, "p2", "trash", gust.id)).toHaveLength(2);
    expect(namedIn(game, "p2", "mainDeck", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", order.id)).toHaveLength(1);
  });

  it("mode 0 rejects a card from the caster's own trash", () => {
    const game = makeGame(
      { p1: { hand: [order.id], base: [sergeant.id] }, p2: { base: [gust.id] } },
      defs,
    );
    const own = toTrash(game, namedIn(game, "p1", "base", sergeant.id)[0]!, "p1");
    toTrash(game, namedIn(game, "p2", "base", gust.id)[0]!, "p2");
    cast(game, "0");
    expect(rejectionOf(() => game.decide([own])).code).toBe("invalid_intent");
  });

  it("mode 1 draws 1 and leaves trash untouched", () => {
    const game = makeGame(
      { p1: { hand: [order.id], mainDeck: [gust.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const enemy = toTrash(game, namedIn(game, "p2", "base", sergeant.id)[0]!, "p2");
    cast(game, "1");
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", sergeant.id)).toEqual([enemy]);
  });

  it("is a Reaction castable on the opponent's turn", () => {
    const game = makeGame(
      { p1: { hand: [order.id], mainDeck: [gust.id] }, p2: { mainDeck: [gust.id] } },
      defs,
    );
    opponentsTurn(game);
    game.play(order.id, { seat: "p1" });
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseMode", seat: "p1" });
    game.decide(["1"]);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });
});
