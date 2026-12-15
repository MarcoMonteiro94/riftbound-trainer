import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, hasKeyword } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, free, makeGame, namedIn, placeAt } from "./helpers";

const vex = free("Vex - Mocking");
const solari = free("Solari Shieldbearer");
const poro = free("Daring Poro");
const defs = defsOf(vex, solari, poro);
const providers = DEFAULT_RULES.effectProviders;

function stunAtBattlefield(accept: boolean) {
  const game = makeGame(
    {
      p1: { base: [vex.id], hand: [solari.id] },
      p2: { base: [poro.id] },
    },
    defs,
  );
  const [vexId] = namedIn(game, "p1", "base", vex.id);
  const [enemy] = namedIn(game, "p2", "base", poro.id);
  placeAt(game, 0, "p2", [enemy!]);
  let asked = false;
  game.play(solari.id);
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") return [enemy!];
    if (decision.kind === "yesNo") {
      asked = true;
      return accept;
    }
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return { game, vexId: vexId!, enemy: enemy!, asked };
}

describe("Vex - Mocking: [Shield]. [Tank]. When you Stun an enemy unit at a battlefield, you may move me to that battlefield.", () => {
  it("is registered with Shield, Tank and the optional move", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Vex - Mocking")).toBe(true);
    expect(CARD_SCRIPTS["Vex - Mocking"]!.keywords).toEqual([{ id: "shield" }, { id: "tank" }]);
    expect(CARD_SCRIPTS["Vex - Mocking"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "stunned",
        player: "you",
        filter: { type: "unit", controller: "enemy", location: "battlefield" },
      },
      effect: {
        kind: "may",
        step: { kind: "move", units: "self", to: { locationOf: { bound: "it" } } },
      },
    });
  });

  it("has Shield and Tank", () => {
    const game = makeGame({ p1: { base: [vex.id] } }, defs);
    const [id] = namedIn(game, "p1", "base", vex.id);
    expect(hasKeyword(game.state, game.defs, id!, "shield", providers)).toBe(true);
    expect(hasKeyword(game.state, game.defs, id!, "tank", providers)).toBe(true);
  });

  it("asks and moves to the stunned enemy's battlefield when accepted", () => {
    const { game, vexId, enemy, asked } = stunAtBattlefield(true);
    expect(asked).toBe(true);
    expect(game.state.cards[enemy!]!.stunned).toBe(true);
    expect(game.state.battlefields[0]!.units).toContain(vexId);
    expect(game.state.players.p1.base).not.toContain(vexId);
  });

  it("stays at its location when the move is declined", () => {
    const { game, vexId, asked } = stunAtBattlefield(false);
    expect(asked).toBe(true);
    expect(game.state.players.p1.base).toContain(vexId);
    expect(game.state.battlefields[0]!.units).not.toContain(vexId);
  });

  it("does not trigger when the stunned enemy unit is at a base", () => {
    const game = makeGame(
      { p1: { base: [vex.id], hand: [solari.id] }, p2: { base: [poro.id] } },
      defs,
    );
    const [vexId] = namedIn(game, "p1", "base", vex.id);
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    let asked = false;
    game.play(solari.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [enemy!];
      if (decision.kind === "yesNo") {
        asked = true;
        return true;
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(asked).toBe(false);
    expect(game.state.cards[enemy!]!.stunned).toBe(true);
    expect(game.state.players.p1.base).toContain(vexId);
  });
});
