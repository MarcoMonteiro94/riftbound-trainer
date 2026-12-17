import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  mightOf,
  namedIn,
  placeAt,
  rejectionOf,
  setPool,
  unitDef,
  type Game,
} from "./helpers";

const curtain = free("Curtain Call");
const poro = free("Daring Poro");
const fieldUnitDef = unitDef("curtain-field-unit", 9);
const baseUnitDef = unitDef("curtain-base-unit", 7);
const defs = defsOf(curtain, poro, fieldUnitDef, baseUnitDef);

function playCurtain(
  game: Game,
  modes: readonly string[],
  targets: readonly string[] = [],
  repeats: readonly boolean[] = [],
) {
  game.play(curtain.id);
  let modeIndex = 0;
  let targetIndex = 0;
  let repeatIndex = 0;
  for (let guard = 0; guard < 100; guard++) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "chooseMode") game.decide([modes[modeIndex++]!]);
      else if (decision.kind === "chooseObjects") game.decide([targets[targetIndex++]!]);
      else if (decision.kind === "yesNo") game.decide(repeats[repeatIndex++] ?? false);
      else throw new Error(`Unexpected decision ${decision.kind}`);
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

describe("Curtain Call: [Repeat] — [1] / [C] / [1][C]. Choose one you haven't already chosen — Draw 1. Deal 2 to a unit at a battlefield. Deal 3 to a unit at a base. Give a unit at a battlefield -4 Might this turn.", () => {
  it("is registered with the three Repeat costs and four mutually exclusive modes", () => {
    expect(CARD_SCRIPTS["Curtain Call"]!.keywords).toEqual([
      { id: "repeat", value: { energy: 1 } },
      { id: "repeat", value: { power: ["A"] } },
      { id: "repeat", value: { energy: 1, power: ["A"] } },
    ]);
    expect(CARD_SCRIPTS["Curtain Call"]!.effect).toMatchObject({
      kind: "chooseMode",
      count: 1,
      excludeChosenThisTurn: true,
    });
  });

  it("mode Draw draws 1 without paying Repeat", () => {
    const game = makeGame(
      { p1: { hand: [curtain.id], mainDeck: Array<string>(5).fill(poro.id) } },
      defs,
    );
    playCurtain(game, ["0"]);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(1);
  });

  it("mode battlefield deals 2 only to units at battlefields, and mode base deals 3 only at bases", () => {
    const game = makeGame(
      { p1: { hand: [curtain.id] }, p2: { base: [baseUnitDef.id, fieldUnitDef.id] } },
      defs,
    );
    const [atField] = namedIn(game, "p2", "base", fieldUnitDef.id);
    const [atBase] = namedIn(game, "p2", "base", baseUnitDef.id);
    placeAt(game, 0, "p2", [atField!]);
    playCurtain(game, ["1"], [atField!]);
    expect(game.state.cards[atField!]!.damage).toBe(2);
    expect(game.state.cards[atBase!]!.damage).toBe(0);

    const baseGame = makeGame({ p1: { hand: [curtain.id] }, p2: { base: [baseUnitDef.id] } }, defs);
    const [baseTarget] = namedIn(baseGame, "p2", "base", baseUnitDef.id);
    playCurtain(baseGame, ["2"], [baseTarget!]);
    expect(baseGame.state.cards[baseTarget!]!.damage).toBe(3);
  });

  it("mode -4 Might reduces a unit at a battlefield this turn", () => {
    const game = makeGame({ p1: { hand: [curtain.id] }, p2: { base: [fieldUnitDef.id] } }, defs);
    const [target] = namedIn(game, "p2", "base", fieldUnitDef.id);
    placeAt(game, 0, "p2", [target!]);
    playCurtain(game, ["3"], [target!]);
    expect(mightOf(game, target!)).toBe(5);
  });

  it("rejects a mode whose target is missing (no legal target)", () => {
    const game = makeGame({ p1: { hand: [curtain.id], base: [fieldUnitDef.id] } }, defs);
    game.play(curtain.id);
    // #598: the mode whose target is missing is not offered.
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseMode" });
    expect(game.state.pendingDecision!.options).not.toContain("1");
    expect(rejectionOf(() => game.decide(["1"])).code).toBe("invalid_intent");
  });

  it("paying one Repeat cost executes the effect again and cannot repeat the same mode", () => {
    const game = makeGame(
      {
        p1: { hand: [curtain.id], mainDeck: Array<string>(5).fill(poro.id) },
        p2: { base: [fieldUnitDef.id, baseUnitDef.id] },
      },
      defs,
    );
    const [fieldUnit] = namedIn(game, "p2", "base", fieldUnitDef.id);
    const [baseUnit] = namedIn(game, "p2", "base", baseUnitDef.id);
    placeAt(game, 0, "p2", [fieldUnit!]);
    setPool(game, 1);
    game.play(curtain.id);
    const modes: string[][] = [];
    let targetIndex = 0;
    for (let guard = 0; guard < 100; guard++) {
      const decision = game.state.pendingDecision;
      if (decision !== null) {
        if (decision.kind === "yesNo") game.decide(true);
        else if (decision.kind === "chooseMode") {
          modes.push([...(decision.options as readonly string[])]);
          game.decide([modes.length === 1 ? "0" : "1"]);
        } else if (decision.kind === "chooseObjects") {
          game.decide([targetIndex++ === 0 ? fieldUnit! : baseUnit!]);
        } else throw new Error(`Unexpected decision ${decision.kind}`);
        continue;
      }
      if (game.state.chain.items.length > 0) {
        game.passBoth();
        continue;
      }
      break;
    }
    expect(modes).toHaveLength(2);
    expect(modes[1]).not.toContain("0");
    expect(game.state.cards[fieldUnit!]!.damage).toBe(2);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(1);
  });
});
