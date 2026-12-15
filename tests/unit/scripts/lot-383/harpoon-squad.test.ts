import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  type Game,
} from "../lot-317/helpers";

const harpoon = free("Harpoon Squad");
const sergeant = free("Vanguard Sergeant");
const fieldCard = free("Void Gate");
const defs = defsOf(harpoon, sergeant, fieldCard);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

function moveToBase(game: Game, seat: "p1" | "p2", unit: string) {
  game.apply({
    type: "standardMove",
    seat,
    unitIds: [unit as never],
    destination: { kind: "base", seat },
  });
  resolveAll(game);
}

describe("Harpoon Squad: When I move from a battlefield, give me +2 Might this turn.", () => {
  it("is registered with an origin predicate on unitMoved", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Harpoon Squad")).toBe(true);
    expect(CARD_SCRIPTS["Harpoon Squad"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true }, from: "battlefield" },
      effect: { kind: "giveMight", target: "self", amount: 2, duration: "thisTurn" },
    });
  });

  it("gives itself +2 Might this turn when it moves from a battlefield to base", () => {
    const game = makeGame({ p1: { base: [harpoon.id] } }, defs);
    becomeField(game, 0, "Void Gate", "p1");
    const [unit] = namedIn(game, "p1", "base", harpoon.id);
    placeAt(game, 0, "p1", [unit!]);
    expect(mightOf(game, unit!)).toBe(4);
    moveToBase(game, "p1", unit!);
    expect(mightOf(game, unit!)).toBe(6);
  });

  it("does not trigger on a move from base to a battlefield", () => {
    const game = makeGame({ p1: { base: [harpoon.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", harpoon.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    resolveAll(game);
    expect(mightOf(game, unit!)).toBe(4);
  });

  it("does not trigger for another unit moving from a battlefield", () => {
    const game = makeGame({ p1: { base: [harpoon.id, sergeant.id] } }, defs);
    becomeField(game, 0, "Void Gate", "p1");
    const [squad] = namedIn(game, "p1", "base", harpoon.id);
    const [other] = namedIn(game, "p1", "base", sergeant.id);
    placeAt(game, 0, "p1", [squad!, other!]);
    moveToBase(game, "p1", other!);
    expect(mightOf(game, squad!)).toBe(4);
    expect(mightOf(game, other!)).toBe(4);
  });

  it("triggers on the opponent's turn when its controller moves it from a battlefield", () => {
    const game = makeGame({ p2: { base: [harpoon.id] } }, defs);
    becomeField(game, 0, "Void Gate", "p2");
    const [unit] = namedIn(game, "p2", "base", harpoon.id);
    game.edit((draft) => {
      draft.players.p2.base = [];
      draft.battlefields[0]!.units.push(unit!);
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    moveToBase(game, "p2", unit!);
    expect(mightOf(game, unit!)).toBe(6);
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = makeGame({ p1: { base: [harpoon.id] } }, defs);
      becomeField(game, 0, "Void Gate", "p1");
      const [unit] = namedIn(game, "p1", "base", harpoon.id);
      placeAt(game, 0, "p1", [unit!]);
      moveToBase(game, "p1", unit!);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
