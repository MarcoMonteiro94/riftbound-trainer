import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  driveWith,
  field,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  type Game,
} from "./helpers";

const strike = free("Resonating Strike");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(strike, sergeant, poro);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe("Resonating Strike: [Hidden]. [Reaction]. Move a unit you control at a different location to a battlefield you control and give it +2 Might this turn.", () => {
  it("is registered with Hidden and the battlefield/unit choice, move and Might bonus", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Resonating Strike")).toBe(true);
    expect(def("Resonating Strike").keywords).toContainEqual({ id: "reaction" });
    expect(CARD_SCRIPTS["Resonating Strike"]!.keywords).toContainEqual({ id: "hidden" });
    expect(CARD_SCRIPTS["Resonating Strike"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "battlefield", controller: "friendly" },
          bind: "battlefield",
        },
        {
          kind: "choose",
          filter: {
            type: "unit",
            controller: "friendly",
            not: { at: { bound: "battlefield" } },
          },
          bind: "unit",
        },
        { kind: "move", units: { bound: "unit" }, to: { bound: "battlefield" } },
        { kind: "giveMight", target: { bound: "unit" }, amount: 2, duration: "thisTurn" },
      ],
    });
  });

  it("moves a friendly unit at another location to the chosen battlefield and gives it +2 Might", () => {
    const game = makeGame(
      {
        p1: { hand: [strike.id], base: [sergeant.id, poro.id, poro.id] },
        p2: { base: [poro.id] },
      },
      defs,
    );
    game.edit((draft) => {
      for (const index of [0, 1] as const) {
        draft.battlefields[index]!.controller = "p1";
        draft.cards[draft.battlefields[index]!.card]!.controller = "p1";
      }
    });
    const [wanted] = namedIn(game, "p1", "base", sergeant.id);
    const [atField, atOtherField] = namedIn(game, "p1", "base", poro.id);
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p1", [atField!]);
    game.edit((draft) => {
      draft.battlefields[1]!.units.push(atOtherField!);
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== atOtherField);
    });
    const fieldId = field(game, 0).card;
    const otherFieldId = field(game, 1).card;
    game.play(strike.id);
    let firstOptions: readonly string[] = [];
    let secondOptions: readonly string[] = [];
    let picks = 0;
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        picks += 1;
        const options = decision.options as readonly string[];
        if (picks === 1) {
          firstOptions = options;
          return [fieldId];
        }
        secondOptions = options;
        return [wanted!];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    // Only friendly controlled battlefields, and only friendly units elsewhere.
    expect([...firstOptions].sort()).toEqual([fieldId, otherFieldId].sort());
    expect([...secondOptions].sort()).toEqual([wanted!, atOtherField!].sort());
    expect(secondOptions).not.toContain(atField);
    expect(secondOptions).not.toContain(enemy);
    expect(field(game, 0).units).toContain(wanted);
    expect(mightOf(game, wanted!)).toBe(6);
    expect(mightOf(game, atField!)).toBe(2);
    expect(mightOf(game, atOtherField!)).toBe(2);
  });

  it("cannot be played without a friendly battlefield or a unit at another location", () => {
    const noField = makeGame(
      { p1: { hand: [strike.id], base: [sergeant.id] }, p2: { base: [poro.id] } },
      defs,
    );
    expect(rejectionOf(() => noField.play(strike.id)).code).toBe("no_legal_targets");

    const noOther = makeGame(
      { p1: { hand: [strike.id], base: [sergeant.id] }, p2: { base: [poro.id] } },
      defs,
    );
    noOther.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
      draft.cards[draft.battlefields[0]!.card]!.controller = "p1";
    });
    const [only] = namedIn(noOther, "p1", "base", sergeant.id);
    placeAt(noOther, 0, "p1", [only!]);
    expect(rejectionOf(() => noOther.play(strike.id)).code).toBe("no_legal_targets");
  });
});
