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
  rejectionOf,
  type Game,
} from "./helpers";

const spell = free("Frigid Touch");
const unit = free("Vanguard Sergeant");
const defs = defsOf(spell, unit);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

function cast(game: Game, targets: readonly string[], payRepeat: boolean) {
  game.play(spell.id);
  let askedRepeat = false;
  let picked = 0;
  for (let guard = 0; guard < 40; guard++) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "chooseObjects") game.decide([targets[picked++]!]);
      else if (decision.kind === "yesNo") {
        askedRepeat = true;
        game.decide(payRepeat);
      } else throw new Error(`Unexpected decision ${decision.kind}`);
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return { askedRepeat };
  }
  throw new Error("The chain did not settle");
}

describe("Frigid Touch: [Reaction]. [Repeat] :rb_energy_2:. Give a unit -2 :rb_might: this turn.", () => {
  it("is registered with Reaction, Repeat [2] and the -2 Might effect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Frigid Touch")).toBe(true);
    expect(CARD_SCRIPTS["Frigid Touch"]!.keywords).toEqual([
      { id: "repeat", value: { energy: 2 } },
    ]);
    expect(def("Frigid Touch").keywords).toContainEqual({ id: "reaction" });
    expect(CARD_SCRIPTS["Frigid Touch"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
        { kind: "giveMight", target: { bound: "unit" }, amount: -2, duration: "thisTurn" },
      ],
    });
  });

  it("gives one unit -2 Might this turn; paying Repeat can hit a second target", () => {
    const unpaid = makeGame({ p1: { hand: [spell.id] }, p2: { base: [unit.id, unit.id] } }, defs);
    const [first, second] = namedIn(unpaid, "p2", "base", unit.id);
    cast(unpaid, [first!], false);
    expect(mightOf(unpaid, first!)).toBe(2);
    expect(mightOf(unpaid, second!)).toBe(4);

    const paid = makeGame({ p1: { hand: [spell.id] }, p2: { base: [unit.id, unit.id] } }, defs);
    const [a, b] = namedIn(paid, "p2", "base", unit.id);
    paid.edit((draft) => {
      draft.runePools.p1.energy = 2;
    });
    cast(paid, [a!, b!], true);
    expect(mightOf(paid, a!)).toBe(2);
    expect(mightOf(paid, b!)).toBe(2);
    expect(paid.state.runePools.p1.energy).toBe(0);
  });

  it("is a Reaction castable on the opponent's turn and rejects with no unit", () => {
    const game = makeGame({ p1: { hand: [spell.id] }, p2: { base: [unit.id] } }, defs);
    const [target] = namedIn(game, "p2", "base", unit.id);
    opponentsTurn(game);
    cast(game, [target!], false);
    expect(mightOf(game, target!)).toBe(2);

    const empty = makeGame({ p1: { hand: [spell.id] } }, defs);
    expect(rejectionOf(() => empty.play(spell.id)).code).toBe("no_legal_targets");
  });
});
