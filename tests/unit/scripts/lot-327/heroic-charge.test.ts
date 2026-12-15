import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  opponentsTurn,
  placeAt,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const charge = free("Heroic Charge");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(charge, sergeant);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe("Heroic Charge: [Action]. Give a friendly unit +1 Might this turn and Stun an enemy unit at its location.", () => {
  it("is registered with the printed Action timing and the bound-location enemy target", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Heroic Charge")).toBe(true);
    expect(def("Heroic Charge").keywords).toContainEqual({ id: "action" });
    expect(CARD_SCRIPTS["Heroic Charge"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "unit", controller: "friendly" },
          count: { exact: 1 },
          bind: "friendly",
        },
        { kind: "giveMight", target: { bound: "friendly" }, amount: 1, duration: "thisTurn" },
        {
          kind: "choose",
          filter: {
            type: "unit",
            controller: "enemy",
            atLocationOf: { bound: "friendly" },
          },
          count: { exact: 1 },
          bind: "enemy",
        },
        { kind: "stun", target: { bound: "enemy" } },
      ],
    });
  });

  it("offers only enemies at the friendly unit's location and stuns the chosen one", () => {
    const game = makeGame(
      {
        p1: { hand: [charge.id], base: [sergeant.id] },
        p2: { base: [sergeant.id, sergeant.id, sergeant.id] },
      },
      defs,
    );
    const [mine] = namedIn(game, "p1", "base", sergeant.id);
    const [hereA, hereB, elsewhere] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p1", [mine!]);
    game.edit((draft) => {
      draft.players.p2.base = draft.players.p2.base.filter((id) => id !== hereA! && id !== hereB!);
      draft.battlefields[0]!.units.push(hereA!, hereB!);
    });
    game.play(charge.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const options = game.state.pendingDecision!.options as readonly string[];
    expect([...options].sort()).toEqual([hereA!, hereB!].sort());
    expect(options).not.toContain(elsewhere);
    game.decide([hereA!]);
    resolveAll(game);
    expect(mightOf(game, mine!)).toBe(5);
    expect(game.state.cards[hereA!]!.stunned).toBe(true);
    expect(game.state.cards[hereB!]!.stunned ?? false).toBe(false);
    expect(game.state.cards[elsewhere!]!.stunned ?? false).toBe(false);
  });

  it("can only be played when an enemy unit is at the friendly unit's location", () => {
    const game = makeGame(
      { p1: { hand: [charge.id], base: [sergeant.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!]);
    expect(rejectionOf(() => game.play(charge.id)).code).toBe("no_legal_targets");
  });

  it("is an Action spell and cannot be played on the opponent's turn", () => {
    const game = makeGame({ p1: { hand: [charge.id] }, p2: {} }, defs);
    opponentsTurn(game);
    expect(rejectionOf(() => game.play(charge.id, { seat: "p1" })).code).toBe("invalid_timing");
  });
});
