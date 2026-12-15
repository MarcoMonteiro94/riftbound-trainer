import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, type Game } from "./helpers";

const strike = free("Skyward Strike");
const poro = free("Daring Poro");
const defs = defsOf(strike, poro);

function playStrike(game: Game, picks: readonly string[], destination: string) {
  const chooseOptions: (readonly string[])[] = [];
  game.play(strike.id);
  let picked = 0;
  let resolved = false;
  for (let guard = 0; guard < 60; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "chooseObjects") {
        chooseOptions.push(decision.options as readonly string[]);
        game.decide([picks[picked++]!]);
      } else if (decision.kind === "chooseLocation") {
        const options = decision.options as readonly string[];
        expect(options).toContain(destination);
        game.decide(destination);
        resolved = true;
      } else {
        throw new Error(`Unexpected decision ${decision.kind}`);
      }
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    break;
  }
  expect(resolved).toBe(true);
  return chooseOptions;
}

describe("Skyward Strike: Move an enemy unit. [Level 6] [Stun] an enemy unit.", () => {
  it("is registered with the move and the level-6 conditional stun", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Skyward Strike")).toBe(true);
    expect(CARD_SCRIPTS["Skyward Strike"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "unit", controller: "enemy" },
          count: { exact: 1 },
          bind: "target",
        },
        { kind: "move", units: { bound: "target" }, to: "chosen" },
        {
          kind: "choose",
          filter: { type: "unit", controller: "enemy" },
          count: { exact: 1 },
          bind: "stunned",
          condition: { kind: "xp", whose: "you", compare: { op: "gte", value: 6 } },
        },
        { kind: "stun", target: { bound: "stunned" } },
      ],
    });
  });

  it("moves an enemy unit without stunning below 6 XP", () => {
    const game = makeGame({ p1: { hand: [strike.id] }, p2: { base: [poro.id, poro.id] } }, defs);
    const [a, b] = namedIn(game, "p2", "base", poro.id);
    const field0 = game.state.battlefields[0]!.card;
    const options = playStrike(game, [a!], field0);
    expect(options).toHaveLength(1);
    expect([...options[0]!].sort()).toEqual([a!, b!].sort());
    expect(game.state.battlefields[0]!.units).toEqual([a]);
    expect(namedIn(game, "p2", "base", poro.id)).toEqual([b]);
    expect(game.state.cards[a!]!.stunned).toBeUndefined();
    expect(game.state.cards[b!]!.stunned).toBeUndefined();
  });

  it("stuns an enemy unit in addition to moving one at 6+ XP", () => {
    const game = makeGame({ p1: { hand: [strike.id] }, p2: { base: [poro.id, poro.id] } }, defs);
    const [a, b] = namedIn(game, "p2", "base", poro.id);
    game.edit((draft) => {
      draft.players.p1.xp = 6;
    });
    const field0 = game.state.battlefields[0]!.card;
    const options = playStrike(game, [a!, b!], field0);
    expect(options).toHaveLength(2);
    expect([...options[0]!].sort()).toEqual([a!, b!].sort());
    expect([...options[1]!].sort()).toEqual([a!, b!].sort());
    expect(game.state.battlefields[0]!.units).toEqual([a]);
    expect(namedIn(game, "p2", "base", poro.id)).toEqual([b]);
    expect(game.state.cards[b!]!.stunned).toBe(true);
    expect(game.state.cards[a!]!.stunned).toBeUndefined();
  });

  it("cannot be played without an enemy unit", () => {
    const noEnemy = makeGame({ p1: { hand: [strike.id] } }, defs);
    expect(rejectionOf(() => noEnemy.play(strike.id)).code).toBe("no_legal_targets");

    const onlyFriendly = makeGame({ p1: { hand: [strike.id], base: [poro.id] } }, defs);
    expect(rejectionOf(() => onlyFriendly.play(strike.id)).code).toBe("no_legal_targets");
  });
});
