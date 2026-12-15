import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hashState, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { attack, baseOf, defsOf, free, makeGame, resolveAll, toBattlefield } from "./helpers";

const sage = free("Zephyr Sage");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(sage, sergeant);
const providers = DEFAULT_RULES.effectProviders;

describe("Zephyr Sage: [Shield].", () => {
  it("is registered with the Shield keyword", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Zephyr Sage")).toBe(true);
    const game = makeGame({ p1: { base: [sage.id] } }, defs);
    const unit = baseOf(game, "p1")[0]!;
    expect(keywordsOf(game.state, game.defs, unit, providers)).toEqual([
      { id: "shield", value: 1 },
    ]);
    expect(getMight(game.state, game.defs, unit, providers)).toBe(6);
  });

  it("is played to the Base exhausted", () => {
    const game = makeGame({ p1: { hand: [sage.id] } }, defs);
    game.play(sage.id);
    resolveAll(game);
    const unit = baseOf(game, "p1").find((id) => game.state.cards[id]!.defId === sage.id)!;
    expect(game.state.cards[unit]).toMatchObject({ exhausted: true });
  });

  it("has +1 Might while it is a defender", () => {
    const game = makeGame(
      { p1: { base: [sergeant.id] }, p2: { base: [sage.id, sergeant.id] } },
      defs,
    );
    const [defender, other] = baseOf(game, "p2");
    toBattlefield(game, defender!, 0);
    toBattlefield(game, other!, 0);
    const attacker = baseOf(game, "p1")[0]!;
    attack(game, [attacker]);
    expect(getMight(game.state, game.defs, defender!, providers)).toBe(7);
    expect(getMight(game.state, game.defs, other!, providers)).toBe(4);
  });

  it("gets no Shield Might while it is an attacker", () => {
    const game = makeGame({ p1: { base: [sage.id] }, p2: { base: [sergeant.id] } }, defs);
    const defender = baseOf(game, "p2")[0]!;
    toBattlefield(game, defender, 0);
    const attacker = baseOf(game, "p1")[0]!;
    attack(game, [attacker]);
    expect(getMight(game.state, game.defs, attacker, providers)).toBe(6);
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = makeGame({ p1: { base: [sage.id] } }, defs);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
