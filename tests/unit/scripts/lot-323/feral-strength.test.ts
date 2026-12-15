import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, rejectionOf, type Game } from "./helpers";

const spell = free("Feral Strength");
const unit = free("Vanguard Sergeant");
const defs = defsOf(spell, unit);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

function cast(game: Game, target: string, payRepeat: boolean) {
  game.play(spell.id);
  let askedRepeat = false;
  for (let guard = 0; guard < 40; guard++) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "chooseObjects") game.decide([target]);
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

describe("Feral Strength: [Reaction]. [Repeat] :rb_energy_2:. Give a unit +2 :rb_might: this turn.", () => {
  it("is registered with Reaction, Repeat [2] and the +2 Might effect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Feral Strength")).toBe(true);
    expect(CARD_SCRIPTS["Feral Strength"]!.keywords).toEqual([
      { id: "repeat", value: { energy: 2 } },
    ]);
    expect(def("Feral Strength").keywords).toContainEqual({ id: "reaction" });
    expect(CARD_SCRIPTS["Feral Strength"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
        { kind: "giveMight", target: { bound: "target" }, amount: 2, duration: "thisTurn" },
      ],
    });
  });

  it("gives +2 Might this turn; paying Repeat gives +4", () => {
    const unpaid = makeGame(
      { p1: { hand: [spell.id], base: [unit.id] }, p2: { base: [unit.id] } },
      defs,
    );
    const [mine] = namedIn(unpaid, "p1", "base", unit.id);
    const [theirs] = namedIn(unpaid, "p2", "base", unit.id);
    unpaid.edit((draft) => {
      draft.runePools.p1.energy = 2;
    });
    cast(unpaid, mine!, false);
    expect(mightOf(unpaid, mine!)).toBe(6);
    expect(mightOf(unpaid, theirs!)).toBe(4);
    expect(unpaid.state.runePools.p1.energy).toBe(2);

    const paid = makeGame(
      { p1: { hand: [spell.id], base: [unit.id] }, p2: { base: [unit.id] } },
      defs,
    );
    const [paidMine] = namedIn(paid, "p1", "base", unit.id);
    const [paidTheirs] = namedIn(paid, "p2", "base", unit.id);
    paid.edit((draft) => {
      draft.runePools.p1.energy = 2;
    });
    cast(paid, paidTheirs!, true);
    expect(mightOf(paid, paidTheirs!)).toBe(8);
    expect(mightOf(paid, paidMine!)).toBe(4);
    expect(paid.state.runePools.p1.energy).toBe(0);
  });

  it("is a Reaction castable on the opponent's turn", () => {
    const game = makeGame({ p1: { hand: [spell.id], base: [unit.id] } }, defs);
    const [mine] = namedIn(game, "p1", "base", unit.id);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p1";
    });
    cast(game, mine!, false);
    expect(mightOf(game, mine!)).toBe(6);
  });

  it("offers no Repeat question without the Energy and rejects with no target", () => {
    const noEnergy = makeGame({ p1: { hand: [spell.id], base: [unit.id] } }, defs);
    const [mine] = namedIn(noEnergy, "p1", "base", unit.id);
    expect(cast(noEnergy, mine!, true).askedRepeat).toBe(false);
    expect(mightOf(noEnergy, mine!)).toBe(6);

    const noTarget = makeGame({ p1: { hand: [spell.id] } }, defs);
    expect(rejectionOf(() => noTarget.play(spell.id)).code).toBe("no_legal_targets");
  });
});
