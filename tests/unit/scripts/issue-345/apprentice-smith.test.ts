import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  def,
  defsOf,
  field,
  free,
  makeGame,
  namedIn,
  resolveAll,
  type Game,
} from "./helpers";

const smith = free("Apprentice Smith");
const machete = def("Hunter's Machete");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(smith, machete, sergeant, gust);

function move(deck: readonly string[]) {
  const game = makeGame(
    {
      p1: { base: [smith.id], mainDeck: deck },
      p2: { mainDeck: Array<string>(5).fill(gust.id) },
    },
    defs,
  );
  becomeField(game, 0, "Vanguard Sergeant", "p1");
  const [mine] = namedIn(game, "p1", "base", smith.id);
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [mine!],
    destination: { kind: "battlefield", id: field(game, 0).card },
  });
  resolveAll(game);
  return game;
}

describe("Apprentice Smith: When I move, reveal the top card; draw it if a gear, otherwise recycle it.", () => {
  it("is registered with the move trigger and the gear condition", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Apprentice Smith")).toBe(true);
    expect(CARD_SCRIPTS["Apprentice Smith"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "reveal", amount: 1, bind: "revealed" },
          {
            kind: "chooseFromLooked",
            from: { bound: "revealed" },
            filter: { type: "gear" },
            count: { exact: 1 },
            bind: "chosen",
          },
          { kind: "moveLooked", to: "hand" },
          { kind: "recycle" },
        ],
      },
    });
  });

  it("draws the top card when it is a gear", () => {
    const game = move([machete.id, sergeant.id, gust.id, gust.id, gust.id]);
    expect(namedIn(game, "p1", "hand", machete.id)).toHaveLength(1);
    expect(game.state.players.p1.mainDeck).toHaveLength(4);
    expect(namedIn(game, "p1", "hand", sergeant.id)).toHaveLength(0);
  });

  it("recycles the top card when it is not a gear", () => {
    const game = move([sergeant.id, gust.id, gust.id, gust.id, gust.id]);
    expect(namedIn(game, "p1", "hand", sergeant.id)).toHaveLength(0);
    expect(game.state.players.p1.mainDeck).toHaveLength(5);
    expect(game.state.cards[game.state.players.p1.mainDeck.at(-1)!]!.defId).toBe(sergeant.id);
  });

  it("does nothing with an empty deck", () => {
    const game: Game = move([]);
    expect(game.state.players.p1.hand).toHaveLength(0);
    expect(game.state.players.p1.mainDeck).toHaveLength(0);
  });
});
