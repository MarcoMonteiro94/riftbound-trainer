import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, opponentsTurn, rejectionOf, resolveAll } from "./helpers";

const spell = free("Combat Experience");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(spell, sergeant);
const providers = DEFAULT_RULES.effectProviders;

describe("Combat Experience: [Reaction]. Give a unit +1 Might this turn. [Level 6] Give it +3 this turn instead.", () => {
  it("is registered as a Reaction with the level-6 conditional Might", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Combat Experience")).toBe(true);
    expect(CARD_SCRIPTS["Combat Experience"]!.keywords).toEqual([{ id: "reaction" }]);
    expect(CARD_SCRIPTS["Combat Experience"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
        {
          kind: "if",
          condition: { kind: "xp", whose: "you", compare: { op: "gte", value: 6 } },
          then: { kind: "giveMight", target: { bound: "target" }, amount: 3, duration: "thisTurn" },
          else: { kind: "giveMight", target: { bound: "target" }, amount: 1, duration: "thisTurn" },
        },
      ],
    });
  });

  it("gives +1 Might below 6 XP", () => {
    const game = makeGame({ p1: { hand: [spell.id], base: [sergeant.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    game.play(spell.id);
    resolveAll(game);
    expect(getMight(game.state, game.defs, unit!, providers)).toBe(5);
  });

  it("gives +3 Might instead at 6+ XP", () => {
    const game = makeGame({ p1: { hand: [spell.id], base: [sergeant.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    game.edit((draft) => {
      draft.players.p1.xp = 6;
    });
    game.play(spell.id);
    resolveAll(game);
    expect(getMight(game.state, game.defs, unit!, providers)).toBe(7);
  });

  it("can be played as a Reaction during the opponent's turn", () => {
    const game = makeGame({ p1: { hand: [spell.id], base: [sergeant.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    opponentsTurn(game);
    game.play(spell.id);
    resolveAll(game);
    expect(getMight(game.state, game.defs, unit!, providers)).toBe(5);
  });

  it("cannot be played without a unit", () => {
    const game = makeGame({ p1: { hand: [spell.id] } }, defs);
    expect(rejectionOf(() => game.play(spell.id)).code).toBe("no_legal_targets");
  });
});
