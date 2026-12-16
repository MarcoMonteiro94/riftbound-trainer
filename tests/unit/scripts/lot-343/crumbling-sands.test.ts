import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, free, makeGame, namedIn, rejectionOf, type Game } from "./helpers";

const sands = free("Crumbling Sands");
const poro = free("Daring Poro");
const probe: CardDefinition = {
  id: "spell-probe",
  name: "Spell Probe",
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: { kind: "draw", who: "you", amount: 1 },
};
const defs = defsOf(sands, poro, probe);

function opponentsTurn(game: Game) {
  game.edit((draft) => {
    draft.turn.turnPlayer = "p2";
    draft.chain.priority = "p2";
    draft.turn.phase = "main";
  });
}

describe("Crumbling Sands: [Reaction]. Counter a spell if an opponent has played another spell this turn.", () => {
  it("is registered with the conditional counter", () => {
    expect(CARD_SCRIPTS["Crumbling Sands"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "spell" }, bind: "spell" },
        { kind: "if", condition: { kind: "any" }, then: { kind: "counter" } },
      ],
    });
  });

  it("counters a spell when the opponent already played another spell this turn", () => {
    const game = makeGame(
      {
        p1: { hand: [sands.id], mainDeck: [poro.id, poro.id] },
        p2: { hand: [probe.id, probe.id], mainDeck: [poro.id, poro.id, poro.id] },
      },
      defs,
    );
    opponentsTurn(game);
    game.play(probe.id, { seat: "p2" });
    driveWith(game, () => {
      throw new Error("No decision expected");
    });
    expect(namedIn(game, "p2", "hand", poro.id)).toHaveLength(1);
    game.play(probe.id, { seat: "p2" });
    game.apply({ type: "passPriority", seat: "p2" });
    game.play(sands.id, { seat: "p1" });
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [decision.options[0]!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p2", "hand", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", probe.id)).toHaveLength(2);
    expect(namedIn(game, "p1", "trash", sands.id)).toHaveLength(1);
  });

  it("does not counter the opponent's only spell this turn", () => {
    const game = makeGame(
      {
        p1: { hand: [sands.id], mainDeck: [poro.id, poro.id] },
        p2: { hand: [probe.id], mainDeck: [poro.id, poro.id] },
      },
      defs,
    );
    opponentsTurn(game);
    game.play(probe.id, { seat: "p2" });
    game.apply({ type: "passPriority", seat: "p2" });
    game.play(sands.id, { seat: "p1" });
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [decision.options[0]!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p2", "hand", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", probe.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", sands.id)).toHaveLength(1);
  });

  it("rejects when there is no spell on the chain", () => {
    const game = makeGame(
      { p1: { hand: [sands.id] }, p2: { base: [poro.id], mainDeck: [] } },
      defs,
    );
    expect(rejectionOf(() => game.play(sands.id)).code).toBe("no_legal_targets");
  });
});
