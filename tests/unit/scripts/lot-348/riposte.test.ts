import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const providers = DEFAULT_RULES.effectProviders;
const riposte = free("Riposte");
const incinerate = def("Incinerate");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(riposte, incinerate, poro, sergeant);
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe("Riposte: Choose a friendly unit and a spell. Counter that spell and give that unit +Might equal to that spell's Energy cost this turn.", () => {
  it("is registered with the counter and Might equal to the countered spell's cost", () => {
    expect(CARD_SCRIPTS["Riposte"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit", controller: "friendly" } },
        { kind: "choose", filter: { type: "spell" } },
        { kind: "counter", target: { bound: "spell" } },
        { kind: "giveMight", amount: { costOf: { bound: "spell" } }, duration: "thisTurn" },
      ],
    });
  });

  it("counters an enemy spell and gives the chosen friendly unit its Energy cost as Might", () => {
    const game = makeGame(
      {
        p1: { hand: [incinerate.id], base: [sergeant.id] },
        p2: { hand: [riposte.id], base: [poro.id] },
      },
      defs,
    );
    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
    });
    const [sergeantId] = namedIn(game, "p1", "base", sergeant.id);
    const [poroId] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p1", [sergeantId!]);
    game.play(incinerate.id, { seat: "p1" });
    game.apply({ type: "passPriority", seat: "p1" });
    game.play(riposte.id, { seat: "p2" });
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", incinerate.id)).toHaveLength(1);
    expect(game.state.cards[sergeantId!]!.damage).toBe(0);
    expect(mightOf(game, poroId!)).toBe(4);
  });

  it("rejects with no friendly unit or with no spell to counter", () => {
    const noUnit = makeGame(
      { p1: { hand: [incinerate.id], base: [sergeant.id] }, p2: { hand: [riposte.id] } },
      defs,
    );
    noUnit.edit((draft) => {
      draft.runePools.p1.energy = 2;
    });
    const [target] = namedIn(noUnit, "p1", "base", sergeant.id);
    placeAt(noUnit, 0, "p1", [target!]);
    noUnit.play(incinerate.id, { seat: "p1" });
    noUnit.apply({ type: "passPriority", seat: "p1" });
    expect(rejectionOf(() => noUnit.play(riposte.id, { seat: "p2" })).code).toBe(
      "no_legal_targets",
    );

    const noSpell = makeGame(
      { p1: { hand: [riposte.id], base: [poro.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    expect(rejectionOf(() => noSpell.play(riposte.id)).code).toBe("no_legal_targets");
  });
});
