import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, resolveAll, rejectionOf } from "./helpers";

const spell = free("Vault Breaker");
const unit = free("Vanguard Sergeant");
const enemy = free("Vanguard Sergeant");
const defs = defsOf(spell, unit, enemy);
const providers = DEFAULT_RULES.effectProviders;

const keywordIds = (game: ReturnType<typeof makeGame>, id: string) =>
  keywordsOf(game.state, game.defs, id as never, providers).map((kw) => kw.id);

describe("Vault Breaker: [Action]. Give a unit [Assault 2] and [Ganking] this turn.", () => {
  it("is registered with Action and both granted keywords this turn", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Vault Breaker")).toBe(true);
    expect(CARD_SCRIPTS["Vault Breaker"]!.keywords).toEqual([{ id: "action" }]);
    expect(def("Vault Breaker").keywords).toContainEqual({ id: "action" });
    expect(CARD_SCRIPTS["Vault Breaker"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
        { kind: "grantKeyword", keyword: "assault", value: 2, duration: "thisTurn" },
        { kind: "grantKeyword", keyword: "ganking", duration: "thisTurn" },
      ],
    });
  });

  it("gives any unit Assault 2 and Ganking this turn", () => {
    const game = makeGame(
      { p1: { hand: [spell.id], base: [unit.id] }, p2: { base: [enemy.id] } },
      defs,
    );
    const [mine] = namedIn(game, "p1", "base", unit.id);
    const [theirs] = namedIn(game, "p2", "base", enemy.id);
    game.play(spell.id);
    expect([...(game.state.pendingDecision!.options as string[])].sort()).toEqual(
      [mine!, theirs!].sort(),
    );
    game.decide([theirs!]);
    resolveAll(game);
    expect(keywordsOf(game.state, game.defs, theirs!, providers)).toEqual(
      expect.arrayContaining([{ id: "assault", value: 2 }, { id: "ganking" }]),
    );
    expect(keywordIds(game, mine!)).not.toContain("ganking");
  });

  it("rejects with no unit on the board", () => {
    const game = makeGame({ p1: { hand: [spell.id] } }, defs);
    expect(rejectionOf(() => game.play(spell.id)).code).toBe("no_legal_targets");
  });
});
