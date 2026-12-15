import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, opponentsTurn, rejectionOf, type Game } from "./helpers";

const bonds = free("Bonds of Strength");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(bonds, sergeant, poro);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);

function drive(game: Game, repeat: boolean) {
  for (let guard = 0; guard < 40; guard++) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "yesNo") game.decide(repeat);
      else if (decision.kind === "chooseObjects") {
        const options = decision.options as readonly CardInstanceId[];
        game.decide(options.slice(0, 2));
      } else throw new Error(`Unexpected decision ${decision.kind}`);
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return;
  }
  throw new Error("The chain did not settle");
}

describe("Bonds of Strength: [Reaction]. [Repeat] [2]. Give two friendly units each +1 Might this turn.", () => {
  it("is registered with Repeat [2]", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Bonds of Strength")).toBe(true);
    expect(CARD_SCRIPTS["Bonds of Strength"]!.keywords).toEqual([
      { id: "repeat", value: { energy: 2 } },
    ]);
  });

  it("gives two friendly units +1 Might this turn, not a third friendly unit nor an enemy", () => {
    const game = makeGame(
      {
        p1: { hand: [bonds.id], base: [sergeant.id, sergeant.id, poro.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const units = namedIn(game, "p1", "base", sergeant.id);
    const third = namedIn(game, "p1", "base", poro.id)[0]!;
    const enemy = namedIn(game, "p2", "base", sergeant.id)[0]!;
    game.play(bonds.id);
    const decision = game.state.pendingDecision!;
    expect(decision).toMatchObject({ kind: "chooseObjects" });
    const options = decision.options as readonly CardInstanceId[];
    expect(options).toContain(units[0]);
    expect(options).toContain(units[1]);
    game.decide([units[0]!, units[1]!]);
    drive(game, false);
    expect(mightOf(game, units[0]!)).toBe(5);
    expect(mightOf(game, units[1]!)).toBe(5);
    expect(mightOf(game, third)).toBe(2);
    expect(mightOf(game, enemy)).toBe(4);
  });

  it("paid Repeat applies the effect a second time", () => {
    const game = makeGame(
      {
        p1: { hand: [bonds.id], base: [sergeant.id, poro.id] },
      },
      defs,
    );
    const units = namedIn(game, "p1", "base", sergeant.id);
    const poroId = namedIn(game, "p1", "base", poro.id)[0]!;
    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
    });
    game.play(bonds.id);
    drive(game, true);
    expect(mightOf(game, units[0]!)).toBe(6);
    expect(mightOf(game, poroId)).toBe(4);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("rejects with fewer than two friendly units and is a [Reaction]", () => {
    const lonely = makeGame({ p1: { hand: [bonds.id], base: [poro.id] } }, defs);
    expect(rejectionOf(() => lonely.play(bonds.id)).code).toBe("no_legal_targets");

    const reaction = makeGame({ p1: { hand: [bonds.id], base: [sergeant.id, poro.id] } }, defs);
    opponentsTurn(reaction);
    reaction.play(bonds.id, { seat: "p1" });
    drive(reaction, false);
    expect(namedIn(reaction, "p1", "trash", bonds.id)).toHaveLength(1);
  });
});
