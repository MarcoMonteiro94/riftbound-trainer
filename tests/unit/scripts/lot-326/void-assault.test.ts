import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, drive, free, makeGame, namedIn, rejectionOf } from "./helpers";

const assault = free("Void Assault");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(assault, sergeant, poro);

describe("Void Assault: Move a friendly unit, then move an enemy unit.", () => {
  it("is registered with two moves", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Void Assault")).toBe(true);
    expect(CARD_SCRIPTS["Void Assault"]!.effect).toMatchObject({ kind: "sequence" });
  });

  it("moves the chosen friendly unit and then the chosen enemy unit to chosen locations", () => {
    const game = makeGame(
      { p1: { hand: [assault.id], base: [sergeant.id] }, p2: { base: [poro.id] } },
      defs,
    );
    const [friendly] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    const field0 = game.state.battlefields[0]!.card;
    const field1 = game.state.battlefields[1]!.card;
    game.play(assault.id);
    let moves = 0;
    drive(game, (decision) => {
      if (decision.kind === "chooseLocation") {
        moves += 1;
        return moves === 1 ? field0 : field1;
      }
      if (decision.kind === "chooseBattlefield") return decision.options[0];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.battlefields[0]!.units).toContain(friendly);
    expect(game.state.battlefields[1]!.units).toContain(enemy);
  });

  it("rejects when either side has no unit to move", () => {
    const noEnemy = makeGame({ p1: { hand: [assault.id], base: [sergeant.id] } }, defs);
    expect(rejectionOf(() => noEnemy.play(assault.id)).code).toBe("no_legal_targets");

    const noFriendly = makeGame({ p1: { hand: [assault.id] }, p2: { base: [poro.id] } }, defs);
    expect(rejectionOf(() => noFriendly.play(assault.id)).code).toBe("no_legal_targets");
  });

  it("makes you the attacker when both move to a battlefield you do not control", () => {
    const game = makeGame(
      { p1: { hand: [assault.id], base: [sergeant.id] }, p2: { base: [poro.id] } },
      defs,
    );
    const [friendly] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    const field0 = game.state.battlefields[0]!.card;
    game.edit((draft) => {
      draft.battlefields[0]!.controller = "p2";
      draft.cards[field0]!.controller = "p2";
    });
    game.play(assault.id);
    drive(game, (decision) => {
      if (decision.kind === "chooseLocation") return field0;
      if (decision.kind === "chooseBattlefield") return decision.options[0];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.battlefields[0]!.units).toEqual(expect.arrayContaining([friendly!, enemy!]));
    expect(game.state.battlefields[0]!.contestedBy).toBe("p1");
  });
});
