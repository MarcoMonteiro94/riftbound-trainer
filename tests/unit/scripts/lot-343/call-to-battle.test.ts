import { describe, expect, it } from "vitest";
import type { CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, free, makeGame, namedIn, rejectionOf, type Game } from "./helpers";

const call = free("Call to Battle");
const poro = free("Daring Poro");
const defs = defsOf(call, poro);

function stage() {
  const game = makeGame(
    {
      p1: { hand: [call.id], base: [poro.id, poro.id] },
      p2: { base: [poro.id, poro.id] },
    },
    defs,
  );
  const [myUnit, otherMyUnit] = namedIn(game, "p1", "base", poro.id);
  const [theirUnit, otherTheirUnit] = namedIn(game, "p2", "base", poro.id);
  const [field0, field1] = game.state.battlefields.map((bf) => bf.card);
  game.edit((draft) => {
    draft.battlefields[0]!.controller = "p1";
    draft.cards[field0!]!.controller = "p1";
    draft.battlefields[1]!.controller = "p2";
    draft.cards[field1!]!.controller = "p2";
  });
  return {
    game,
    myUnit: myUnit!,
    otherMyUnit: otherMyUnit!,
    theirUnit: theirUnit!,
    otherTheirUnit: otherTheirUnit!,
    field0: field0!,
    field1: field1!,
  };
}

function drive(game: Game) {
  const seen: { seat: string; options: readonly CardInstanceId[] }[] = [];
  driveWith(game, (decision) => {
    if (decision.kind !== "chooseObjects") {
      throw new Error(`Unexpected decision ${decision.kind}`);
    }
    const options = decision.options as readonly CardInstanceId[];
    seen.push({ seat: decision.seat, options });
    return [options[0]!];
  });
  return seen;
}

describe("Call to Battle: Move a unit you control to a battlefield you control. Then, choose an opponent. They move a unit they control to the same battlefield.", () => {
  it("is registered with the two moves and the opponent's resolution choice", () => {
    expect(CARD_SCRIPTS["Call to Battle"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit", controller: "friendly" }, bind: "unit" },
        { kind: "choose", filter: { type: "battlefield", controller: "friendly" }, bind: "field" },
        { kind: "move", units: { bound: "unit" }, to: { bound: "field" } },
        { kind: "choosePlayer", among: "opponent", bind: "opp" },
        {
          kind: "choose",
          when: "resolution",
          chooser: { boundPlayer: { bound: "opp" } },
          filter: { type: "unit", controller: "friendly" },
          bind: "theirUnit",
        },
        {
          kind: "move",
          units: { bound: "theirUnit" },
          to: { bound: "field" },
          actor: { boundPlayer: { bound: "opp" } },
        },
      ],
    });
  });

  it("moves your unit to a battlefield you control and the opponent's unit to the same one", () => {
    const { game, myUnit, otherMyUnit, theirUnit, otherTheirUnit, field1 } = stage();
    game.play(call.id);
    const seen = drive(game);
    expect(seen).toHaveLength(2);
    expect(seen[0]!.seat).toBe("p1");
    expect(seen[0]!.options).toEqual(expect.arrayContaining([myUnit, otherMyUnit]));
    expect(seen[0]!.options).not.toContain(theirUnit);
    expect(seen[1]!.seat).toBe("p2");
    expect(seen[1]!.options).toEqual(expect.arrayContaining([theirUnit, otherTheirUnit]));
    expect(seen[1]!.options).not.toContain(myUnit);
    expect(seen[1]!.options).not.toContain(field1);
    expect(game.state.battlefields[0]!.units).toEqual(expect.arrayContaining([myUnit, theirUnit]));
    expect(game.state.cards[myUnit]!.controller).toBe("p1");
    expect(game.state.cards[theirUnit]!.controller).toBe("p2");
    expect(game.state.players.p1.base).not.toContain(myUnit);
    expect(game.state.players.p2.base).not.toContain(theirUnit);
  });

  it("still moves your unit when the opponent controls no unit", () => {
    const game = makeGame({ p1: { hand: [call.id], base: [poro.id] }, p2: { base: [] } }, defs);
    const [myUnit] = namedIn(game, "p1", "base", poro.id);
    const field0 = game.state.battlefields[0]!.card;
    game.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
      draft.cards[field0]!.controller = "p1";
    });
    game.play(call.id);
    const decisions: string[] = [];
    driveWith(game, (decision) => {
      decisions.push(decision.kind);
      if (decision.kind === "chooseObjects") return [decision.options[0]!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.battlefields[0]!.units).toContain(myUnit!);
  });

  it("rejects without a friendly unit or without a battlefield you control", () => {
    const noUnit = makeGame({ p1: { hand: [call.id] }, p2: { base: [poro.id] } }, defs);
    const field = noUnit.state.battlefields[0]!.card;
    noUnit.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
      draft.cards[field]!.controller = "p1";
    });
    expect(rejectionOf(() => noUnit.play(call.id)).code).toBe("no_legal_targets");

    const noField = makeGame(
      { p1: { hand: [call.id], base: [poro.id] }, p2: { base: [poro.id] } },
      defs,
    );
    expect(rejectionOf(() => noField.play(call.id)).code).toBe("no_legal_targets");
  });
});
