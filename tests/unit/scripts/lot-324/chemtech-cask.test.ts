import { describe, expect, it } from "vitest";
import { tokenDefinitionId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, opponentsTurn, resolveAll, type Game } from "./helpers";

const cask = free("Chemtech Cask");
const spell = free("Premonition");
const unit = free("Vanguard Sergeant");
const reactionUnit = free("Janna - Savior");
const defs = defsOf(cask, spell, unit, reactionUnit);
const goldId = tokenDefinitionId("Gold");

function playSpellOnOpponentTurn(game: Game, answer: boolean) {
  opponentsTurn(game);
  game.play(spell.id, { seat: "p1" });
  let asked = false;
  for (let guard = 0; guard < 40; guard++) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "yesNo") {
        asked = true;
        game.decide(answer);
      } else throw new Error(`Unexpected decision ${decision.kind}`);
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    resolveAll(game);
    return asked;
  }
  throw new Error("The chain did not settle");
}

describe("Chemtech Cask: When you play a spell on an opponent's turn, you may exhaust me to play a Gold gear token exhausted.", () => {
  it("is registered with the optional exhaust-cost spell trigger on the opponent's turn", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Chemtech Cask")).toBe(true);
    expect(CARD_SCRIPTS["Chemtech Cask"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      optional: true,
      trigger: {
        event: "cardPlayed",
        player: "you",
        filter: { type: "spell", controller: "friendly" },
        condition: { kind: "turn", whose: "opponents" },
      },
      cost: { exhaustSelf: true },
      effect: { kind: "playToken", token: "Gold", count: 1, location: "base", exhausted: true },
    });
  });

  it("accepting exhausts the Cask and plays an exhausted Gold token", () => {
    const game = makeGame({ p1: { base: [cask.id], hand: [spell.id] }, p2: {} }, defs);
    const [caskId] = namedIn(game, "p1", "base", cask.id);
    expect(playSpellOnOpponentTurn(game, true)).toBe(true);
    expect(game.state.cards[caskId!]!.exhausted).toBe(true);
    expect(namedIn(game, "p1", "base", goldId)).toHaveLength(1);
    const [gold] = namedIn(game, "p1", "base", goldId);
    expect(game.state.cards[gold!]!.exhausted).toBe(true);
  });

  it("declining leaves the Cask ready and plays no Gold token", () => {
    const game = makeGame({ p1: { base: [cask.id], hand: [spell.id] }, p2: {} }, defs);
    const [caskId] = namedIn(game, "p1", "base", cask.id);
    expect(playSpellOnOpponentTurn(game, false)).toBe(true);
    expect(game.state.cards[caskId!]!.exhausted).toBe(false);
    expect(namedIn(game, "p1", "base", goldId)).toHaveLength(0);
  });

  it("does not trigger on your own turn, for a unit or when already exhausted", () => {
    const own = makeGame({ p1: { base: [cask.id], hand: [spell.id] }, p2: {} }, defs);
    own.play(spell.id);
    resolveAll(own);
    expect(namedIn(own, "p1", "base", goldId)).toHaveLength(0);
    expect(own.state.cards[namedIn(own, "p1", "base", cask.id)[0]!]!.exhausted).toBe(false);

    const nonSpell = makeGame({ p1: { base: [cask.id], hand: [reactionUnit.id] }, p2: {} }, defs);
    opponentsTurn(nonSpell);
    nonSpell.play(reactionUnit.id, { seat: "p1" });
    resolveAll(nonSpell);
    expect(nonSpell.state.pendingDecision).toBeNull();
    expect(namedIn(nonSpell, "p1", "base", goldId)).toHaveLength(0);

    const exhausted = makeGame({ p1: { base: [cask.id], hand: [spell.id] }, p2: {} }, defs);
    const [spent] = namedIn(exhausted, "p1", "base", cask.id);
    exhausted.edit((draft) => {
      draft.cards[spent!]!.exhausted = true;
    });
    expect(playSpellOnOpponentTurn(exhausted, false)).toBe(true);
    expect(namedIn(exhausted, "p1", "base", goldId)).toHaveLength(0);
    expect(exhausted.state.cards[spent!]!.exhausted).toBe(true);
  });
});
