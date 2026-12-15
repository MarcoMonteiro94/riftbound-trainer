import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll, settle, type Game } from "./helpers";

const monument = free("Petricite Monument");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(monument, sergeant, gust);
const providers = DEFAULT_RULES.effectProviders;
const keywords = (game: Game, id: string) =>
  keywordsOf(game.state, game.defs, id as never, providers);

describe("Petricite Monument: [Temporary]. Friendly units have [Deflect].", () => {
  it("is registered with Temporary and the friendly Deflect passive", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Petricite Monument")).toBe(true);
    expect(CARD_SCRIPTS["Petricite Monument"]!.keywords).toContainEqual({ id: "temporary" });
    expect(CARD_SCRIPTS["Petricite Monument"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly" },
          op: { kind: "grantKeyword", keyword: { id: "deflect" } },
        },
      ],
    });
  });

  it("gives friendly units at the Base and battlefields Deflect, not enemy units", () => {
    const game = makeGame(
      {
        p1: { base: [monument.id, sergeant.id, sergeant.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [mine, far] = namedIn(game, "p1", "base", sergeant.id);
    const [theirs] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p1", [far!]);
    expect(keywords(game, mine!)).toContainEqual({ id: "deflect", value: 1 });
    expect(keywords(game, far!)).toContainEqual({ id: "deflect", value: 1 });
    expect(keywords(game, theirs!).map(({ id }) => id)).not.toContain("deflect");
  });

  it("Temporary kills it at the start of its controller's next Beginning Phase and Deflect ends", () => {
    const game = makeGame(
      {
        p1: {
          base: [monument.id, sergeant.id],
          mainDeck: Array<string>(6).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    expect(keywords(game, unit!)).toContainEqual({ id: "deflect", value: 1 });
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    expect(namedIn(game, "p1", "base", monument.id)).toHaveLength(1);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", monument.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "trash", monument.id)).toHaveLength(1);
    expect(keywords(game, unit!)).not.toContainEqual({ id: "deflect", value: 1 });
  });
});
