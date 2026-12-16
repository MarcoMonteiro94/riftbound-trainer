import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, free, makeGame, mightOf, namedIn, resolveAll, settle } from "./helpers";

const relic = free("Forgotten Relic");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const gust = free("Gust");
const defs = defsOf(relic, sergeant, poro, gust);

function answer(game: ReturnType<typeof makeGame>, pick: string) {
  driveWith(game, (decision) => {
    if (decision.kind !== "chooseObjects") throw new Error(`Unexpected ${decision.kind}`);
    const options = decision.options as readonly string[];
    expect(options).toContain(pick);
    return [pick];
  });
}

describe("Forgotten Relic: When you play this or at the start of your Beginning Phase, [Burn 1]. When you burn a unit this way, do this: Give a friendly unit +Might equal to the burned card's Might this turn.", () => {
  it("is registered with the play and Beginning Phase burn triggers plus the reflexive buff", () => {
    expect(CARD_SCRIPTS["Forgotten Relic"]!.abilities).toMatchObject([
      {
        kind: "triggered",
        trigger: { event: "cardPlayed", filter: { self: true } },
        effect: {
          kind: "sequence",
          steps: [
            { kind: "burn", amount: 1, bind: "burned" },
            { kind: "if", then: { kind: "doThis" } },
          ],
        },
      },
      {
        kind: "triggered",
        trigger: { event: "phaseStarted", phase: "beginning", player: "you" },
      },
    ]);
  });

  it("burns 1 when played and gives a friendly unit +Might equal to the burned unit's Might", () => {
    const game = makeGame(
      {
        p1: { hand: [relic.id], base: [poro.id], mainDeck: [sergeant.id, gust.id, gust.id] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", poro.id);
    game.play(relic.id);
    answer(game, unit!);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", sergeant.id)).toHaveLength(1);
    expect(mightOf(game, unit!)).toBe(6);
    expect(namedIn(game, "p1", "base", relic.id)).toHaveLength(1);
  });

  it("does not give Might when the burned card is not a unit", () => {
    const game = makeGame(
      {
        p1: { hand: [relic.id], base: [poro.id], mainDeck: [gust.id, sergeant.id, gust.id] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", poro.id);
    game.play(relic.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", gust.id)).toHaveLength(1);
    expect(mightOf(game, unit!)).toBe(2);
  });

  it("burns 1 at the start of your Beginning Phase and buffs from the burned unit", () => {
    const game = makeGame(
      {
        p1: {
          base: [relic.id, poro.id],
          mainDeck: [sergeant.id, gust.id, gust.id, gust.id, gust.id],
        },
        p2: {
          mainDeck: Array<string>(8).fill(gust.id),
        },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", poro.id);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    resolveAll(game);
    // p2's turn: no trigger for p1's relic.
    expect(mightOf(game, unit!)).toBe(2);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    // p1's Beginning Phase: burn the top card, then the draw of the turn.
    answer(game, unit!);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", sergeant.id)).toHaveLength(1);
    expect(mightOf(game, unit!)).toBe(6);
  });
});
