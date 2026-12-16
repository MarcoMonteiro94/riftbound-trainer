import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  defsOf,
  field,
  free,
  makeGame,
  namedIn,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const pakaa = free("Pakaa Protector");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const poro = free("Daring Poro");
const defs = defsOf(pakaa, sergeant, gust, poro);
const providers = DEFAULT_RULES.effectProviders;

function move(deck: readonly string[]) {
  const game = makeGame(
    {
      p1: { base: [pakaa.id], mainDeck: deck },
      p2: { mainDeck: Array<string>(5).fill(gust.id) },
    },
    defs,
  );
  becomeField(game, 0, "Vanguard Sergeant", "p1");
  const [mine] = namedIn(game, "p1", "base", pakaa.id);
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [mine!],
    destination: { kind: "battlefield", id: field(game, 0).card },
  });
  resolveAll(game);
  return { game, id: mine! };
}

const might = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe("Pakaa Protector: When I move, reveal top card; if a unit draw it, otherwise trash it and give me +2 Might this turn.", () => {
  it("is registered with the move trigger and the unit/else steps", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Pakaa Protector")).toBe(true);
    const ability = CARD_SCRIPTS["Pakaa Protector"]!.abilities[0]!;
    expect(ability).toMatchObject({
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: { kind: "sequence" },
    });
    expect(
      "effect" in ability && ability.effect.kind === "sequence" && ability.effect.steps[0],
    ).toMatchObject({
      kind: "reveal",
      amount: 1,
      bind: "revealed",
    });
  });

  it("draws the top card when it is a unit", () => {
    const { game, id } = move([sergeant.id, gust.id, gust.id, gust.id, gust.id]);
    expect(namedIn(game, "p1", "hand", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", sergeant.id)).toHaveLength(0);
    expect(game.state.players.p1.mainDeck).toHaveLength(4);
    expect(might(game, id)).toBe(4);
  });

  it("trashes a non-unit and gives +2 Might this turn", () => {
    const { game, id } = move([gust.id, poro.id, poro.id, poro.id, poro.id]);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "trash", gust.id)).toHaveLength(1);
    expect(game.state.players.p1.mainDeck).toHaveLength(4);
    expect(might(game, id)).toBe(6);
  });

  it("does nothing with an empty deck", () => {
    const { game, id } = move([]);
    expect(game.state.players.p1.trash).toHaveLength(0);
    expect(game.state.players.p1.hand).toHaveLength(0);
    expect(game.state.players.p1.points).toBe(0);
    expect(might(game, id)).toBe(4);
  });

  it("the +2 Might expires at the end of the turn", () => {
    const { game, id } = move([gust.id, poro.id, poro.id, poro.id, poro.id]);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    expect(might(game, id)).toBe(4);
  });
});
