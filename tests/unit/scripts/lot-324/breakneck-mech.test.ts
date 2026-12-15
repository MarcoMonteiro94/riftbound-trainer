import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, type Game } from "./helpers";

const mech = free("Breakneck Mech");
const otherMech = free("Bubble Bot");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(mech, otherMech, sergeant);
const providers = DEFAULT_RULES.effectProviders;
const keywordIds = (game: Game, id: string) =>
  keywordsOf(game.state, game.defs, id as never, providers).map(({ id }) => id);

describe("Breakneck Mech: Your Mechs have [Deflect] and [Ganking]. I enter ready if you control another Mech.", () => {
  it("is registered with the friendly Mech keyword passive and enter-ready replacement", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Breakneck Mech")).toBe(true);
    expect(CARD_SCRIPTS["Breakneck Mech"]!.abilities).toMatchObject([
      {
        kind: "passive",
        effects: [
          {
            affects: { type: "unit", controller: "friendly", tags: ["Mech"] },
            op: { kind: "grantKeyword", keyword: { id: "deflect" } },
          },
          {
            affects: { type: "unit", controller: "friendly", tags: ["Mech"] },
            op: { kind: "grantKeyword", keyword: { id: "ganking" } },
          },
        ],
      },
      {
        kind: "replacement",
        event: "enterBoard",
        filter: { self: true },
        condition: {
          kind: "count",
          filter: {
            type: "unit",
            controller: "friendly",
            tags: ["Mech"],
            not: { self: true },
          },
          compare: { op: "gte", value: 1 },
        },
        mode: "as",
        replaceWith: [{ kind: "modifyEntry", exhausted: false }],
      },
    ]);
  });

  it("gives Deflect and Ganking to your Mechs only, including itself", () => {
    const game = makeGame(
      {
        p1: { base: [mech.id, otherMech.id, sergeant.id] },
        p2: { base: [otherMech.id] },
      },
      defs,
    );
    const [self] = namedIn(game, "p1", "base", mech.id);
    const [friendlyMech] = namedIn(game, "p1", "base", otherMech.id);
    const [nonMech] = namedIn(game, "p1", "base", sergeant.id);
    const [enemyMech] = namedIn(game, "p2", "base", otherMech.id);
    expect(keywordIds(game, self!)).toEqual(expect.arrayContaining(["deflect", "ganking"]));
    expect(keywordIds(game, friendlyMech!)).toEqual(expect.arrayContaining(["deflect", "ganking"]));
    expect(keywordIds(game, nonMech!)).not.toContain("deflect");
    expect(keywordIds(game, nonMech!)).not.toContain("ganking");
    expect(keywordIds(game, enemyMech!)).not.toContain("deflect");
    expect(keywordIds(game, enemyMech!)).not.toContain("ganking");
  });

  it("enters ready with another friendly Mech, and exhausted without one", () => {
    const withOther = makeGame({ p1: { hand: [mech.id], base: [otherMech.id] } }, defs);
    withOther.play(mech.id);
    resolveAll(withOther);
    const [ready] = namedIn(withOther, "p1", "base", mech.id);
    expect(withOther.state.cards[ready!]!.exhausted).toBe(false);

    const alone = makeGame({ p1: { hand: [mech.id], base: [sergeant.id] } }, defs);
    alone.play(mech.id);
    resolveAll(alone);
    const [exhausted] = namedIn(alone, "p1", "base", mech.id);
    expect(alone.state.cards[exhausted!]!.exhausted).toBe(true);
  });
});
