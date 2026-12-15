import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const call = free("Shadow's Call");
const poro = free("Daring Poro");
const gust = free("Gust");
const defs = defsOf(call, poro, gust);
const providers = DEFAULT_RULES.effectProviders;

describe("Shadow's Call: Choose a friendly unit without [Temporary]. Give it [Temporary]. Draw 2.", () => {
  it("is registered with the temporary grant and draw", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Shadow's Call")).toBe(true);
    expect(CARD_SCRIPTS["Shadow's Call"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "unit", controller: "friendly", not: { keyword: "temporary" } },
          count: { exact: 1 },
          bind: "unit",
        },
        { kind: "grantKeyword", target: { bound: "unit" }, keyword: "temporary" },
        { kind: "draw", amount: 2 },
      ],
    });
  });

  it("gives a chosen friendly unit [Temporary] and draws 2", () => {
    const game = makeGame(
      {
        p1: {
          hand: [call.id],
          base: [poro.id],
          mainDeck: Array<string>(5).fill(gust.id),
        },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", poro.id);
    game.play(call.id);
    resolveAll(game);
    expect(keywordsOf(game.state, game.defs, unit!, providers)).toContainEqual({ id: "temporary" });
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(2);
  });

  it("does not offer an enemy unit or a friendly unit that already has [Temporary]", () => {
    const enemyOnly = makeGame(
      {
        p1: { hand: [call.id], mainDeck: Array<string>(3).fill(gust.id) },
        p2: { base: [poro.id] },
      },
      defs,
    );
    expect(rejectionOf(() => enemyOnly.play(call.id)).code).toBe("no_legal_targets");

    const already = makeGame(
      {
        p1: {
          hand: [call.id, call.id],
          base: [poro.id],
          mainDeck: Array<string>(5).fill(gust.id),
        },
      },
      defs,
    );
    already.play(call.id);
    resolveAll(already);
    expect(rejectionOf(() => already.play(call.id)).code).toBe("no_legal_targets");
  });
});
