import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, free, makeGame, namedIn, resolveAll, settle } from "./helpers";

const fountain = free("Sprite Fountain");
const thermo = free("Thermo Beam");
const gust = free("Gust");
const defs = defsOf(fountain, thermo, gust);
const providers = DEFAULT_RULES.effectProviders;

const assertSprite = (game: ReturnType<typeof makeGame>, id: string) => {
  expect(game.state.cards[id as never]).toMatchObject({ token: true, exhausted: false });
  expect(game.defs[game.state.cards[id as never]!.defId]!.might).toBe(3);
  expect(keywordsOf(game.state, game.defs, id as never, providers)).toContainEqual({
    id: "temporary",
  });
};

describe("Sprite Fountain: [Temporary]. When you play this, play a ready 3 Might Sprite token with [Temporary] to your base. [Deathknell] Repeat this gear's play effect.", () => {
  it("is registered with Temporary, the play trigger and the Deathknell repeat", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Sprite Fountain")).toBe(true);
    expect(CARD_SCRIPTS["Sprite Fountain"]!.keywords).toContainEqual({ id: "temporary" });
    expect(CARD_SCRIPTS["Sprite Fountain"]!.keywords).toContainEqual(
      expect.objectContaining({
        id: "deathknell",
        ability: expect.objectContaining({
          kind: "triggered",
          trigger: { event: "unitKilled", filter: { self: true } },
          effect: {
            kind: "playToken",
            token: "Sprite",
            count: 1,
            location: "base",
            exhausted: false,
            keywords: [{ id: "temporary" }],
          },
        }),
      }),
    );
    expect(CARD_SCRIPTS["Sprite Fountain"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "playToken",
        token: "Sprite",
        count: 1,
        location: "base",
        exhausted: false,
        keywords: [{ id: "temporary" }],
      },
    });
  });

  it("plays a ready Sprite when played and repeats the play effect when it dies", () => {
    const game = makeGame({ p1: { hand: [fountain.id, thermo.id] } }, defs);
    game.play(fountain.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", fountain.id)).toHaveLength(1);
    let tokens = namedIn(game, "p1", "base", "token:Sprite");
    expect(tokens).toHaveLength(1);
    assertSprite(game, tokens[0]!);

    game.play(thermo.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", fountain.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "trash", fountain.id)).toHaveLength(1);
    tokens = namedIn(game, "p1", "base", "token:Sprite");
    expect(tokens).toHaveLength(2);
    for (const token of tokens) assertSprite(game, token);
  });

  it("Temporary kills it at the start of its controller's next Beginning Phase", () => {
    const game = makeGame(
      {
        p1: { hand: [fountain.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    game.play(fountain.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", fountain.id)).toHaveLength(1);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    driveWith(game, (decision) => {
      if (decision.kind === "orderItems") return decision.options as string[];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", fountain.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "trash", fountain.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", "token:Sprite")).toHaveLength(1);
  });
});
