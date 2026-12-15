import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, drive, free, makeGame, namedIn, type Game } from "./helpers";

const rengar = free("Rengar - Pridestalker");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const spell = free("Premonition");
const defs = defsOf(rengar, poro, sergeant, spell);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe("Rengar - Pridestalker: When you play a unit, give a unit +1 Might this turn.", () => {
  it("is registered with the play-unit trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Rengar - Pridestalker")).toBe(true);
    expect(CARD_SCRIPTS["Rengar - Pridestalker"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { type: "unit" } },
    });
  });

  it("gives +1 Might this turn to any chosen unit, including an enemy unit", () => {
    const game = makeGame(
      {
        p1: { legend: rengar.id, base: [sergeant.id], hand: [poro.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    expect(mightOf(game, enemy!)).toBe(4);
    game.play(poro.id);
    drive(game, (decision) => {
      if (decision.kind === "chooseObjects") return [enemy!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(mightOf(game, enemy!)).toBe(5);
  });

  it("does not trigger for an opponent's unit", () => {
    const enemyTurn = makeGame(
      {
        p1: { legend: rengar.id, base: [sergeant.id] },
        p2: { hand: [poro.id], base: [sergeant.id] },
      },
      defs,
    );
    enemyTurn.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    const [unit] = namedIn(enemyTurn, "p2", "base", sergeant.id);
    enemyTurn.play(poro.id, { seat: "p2" });
    drive(enemyTurn, () => {
      throw new Error("Unexpected decision");
    });
    expect(mightOf(enemyTurn, unit!)).toBe(4);
  });

  it("does not trigger for a spell", () => {
    const game = makeGame(
      {
        p1: {
          legend: rengar.id,
          base: [sergeant.id],
          hand: [spell.id],
          mainDeck: Array<string>(4).fill(poro.id),
        },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p2", "base", sergeant.id);
    game.play(spell.id);
    drive(game, () => {
      throw new Error("Unexpected decision");
    });
    expect(mightOf(game, unit!)).toBe(4);
  });
});
