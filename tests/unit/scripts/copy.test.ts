import { describe, expect, it } from "vitest";
import { TOKEN_DEFINITIONS } from "@/lib/sim/cards/tokens";
import {
  assertConservation,
  getMight,
  hashState,
  keywordsOf,
  type CardDefinition,
} from "@/lib/sim/engine";
import { scenario } from "./harness";

const spell = (id: string): CardDefinition => ({
  id,
  name: id,
  type: "spell",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
});

const model = (id = "model"): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: ["mind"],
  energyCost: 2,
  powerCost: [],
  might: 4,
  tags: ["Shurima"],
  keywords: [{ id: "ganking" }],
});

function resolveSpell(game: ReturnType<typeof scenario>) {
  game.play("spell");
  game.apply({ type: "passPriority", seat: "p1" });
  return game.apply({ type: "passPriority", seat: "p2" });
}

describe("Reflection copy effects (446, #211)", () => {
  it("makes an existing Reflection token a copy of another unit, keeping its status and token identity", () => {
    const game = scenario(
      {
        p1: { hand: ["spell"], base: ["model"], mainDeck: ["spell"] },
        p2: { mainDeck: ["spell"] },
      },
      { ...TOKEN_DEFINITIONS, spell: spell("spell"), model: model() },
      [
        {
          name: "spell",
          abilities: [],
          effect: {
            kind: "sequence",
            steps: [
              {
                kind: "choose",
                filter: { type: "unit", controller: "friendly", location: "base" },
                count: { exact: 1 },
                bind: "model",
              },
              {
                kind: "createToken",
                token: "Reflection",
                count: 1,
                location: "base",
                exhausted: false,
                bind: "reflection",
              },
              { kind: "copyTraits", target: { bound: "reflection" }, from: { bound: "model" } },
            ],
          },
        },
      ],
    );
    const source = game.state.players.p1.base[0]!;
    game.edit((draft) => {
      draft.cards[source]!.exhausted = true;
      draft.cards[source]!.damage = 2;
    });
    resolveSpell(game);
    const reflection = game.state.players.p1.base[1]!;
    expect(game.state.cards[reflection]).toMatchObject({
      defId: "model",
      owner: "p1",
      controller: "p1",
      token: true,
      exhausted: false,
      damage: 0,
    });
    expect(getMight(game.state, game.defs, reflection)).toBe(4);
    expect(keywordsOf(game.state, game.defs, reflection)).toEqual([{ id: "ganking" }]);
    expect(getMight(game.state, game.defs, source)).toBe(4);
    assertConservation(game.state);
  });

  it("copies a token already played through a reflexive trigger (LeBlanc - Deceiver)", () => {
    const game = scenario(
      {
        p1: { hand: ["spell"], mainDeck: ["spell"] },
        p2: { base: ["model"], mainDeck: ["spell"] },
      },
      { ...TOKEN_DEFINITIONS, spell: spell("spell"), model: model() },
      [
        {
          name: "spell",
          abilities: [],
          effect: {
            kind: "sequence",
            steps: [
              {
                kind: "playToken",
                token: "Reflection",
                count: 1,
                location: "base",
                exhausted: false,
                bind: "token",
              },
              {
                kind: "doThis",
                step: {
                  kind: "sequence",
                  steps: [
                    {
                      kind: "choose",
                      filter: { type: "unit", controller: "enemy", location: "base" },
                      count: { exact: 1 },
                      bind: "model",
                    },
                    { kind: "copyTraits", target: { bound: "token" }, from: { bound: "model" } },
                    {
                      kind: "grantKeyword",
                      target: { bound: "token" },
                      keyword: "temporary",
                    },
                  ],
                },
              },
            ],
          },
        },
      ],
    );
    const { events } = resolveSpell(game);
    while (game.state.chain.items.length > 0) {
      const priority = game.state.chain.priority!;
      game.apply({ type: "passPriority", seat: priority });
    }
    const reflection = game.state.players.p1.base[0]!;
    expect(game.state.cards[reflection]).toMatchObject({
      defId: "model",
      owner: "p1",
      controller: "p1",
      token: true,
      exhausted: false,
    });
    expect(getMight(game.state, game.defs, reflection)).toBe(4);
    expect(keywordsOf(game.state, game.defs, reflection)).toEqual(
      expect.arrayContaining([{ id: "ganking" }, { id: "temporary" }]),
    );
    expect(events).toContainEqual(
      expect.objectContaining({ kind: "cardPlayed", card: reflection, defId: "token:Reflection" }),
    );
    expect(game.state.chain.items).toHaveLength(0);
    assertConservation(game.state);
  });

  it("plays two Reflection tokens as copies of one unit, each token independent (Keeper of Masks)", () => {
    const game = scenario(
      {
        p1: { hand: ["spell"], base: ["model"], mainDeck: ["spell"] },
        p2: { mainDeck: ["spell"] },
      },
      { ...TOKEN_DEFINITIONS, spell: spell("spell"), model: model() },
      [
        {
          name: "spell",
          abilities: [],
          effect: {
            kind: "sequence",
            steps: [
              {
                kind: "choose",
                filter: { type: "unit", controller: "friendly", location: "base" },
                count: { exact: 1 },
                bind: "model",
              },
              {
                kind: "playToken",
                token: "Reflection",
                count: 2,
                location: "base",
                copyFrom: { bound: "model" },
              },
            ],
          },
        },
      ],
    );
    const original = game.state.players.p1.base[0]!;
    game.edit((draft) => {
      draft.cards[original]!.exhausted = true;
      draft.cards[original]!.damage = 2;
    });
    resolveSpell(game);
    const copies = game.state.players.p1.base.slice(1);
    expect(copies).toHaveLength(2);
    for (const copy of copies) {
      expect(game.state.cards[copy]).toMatchObject({
        defId: "model",
        token: true,
        controller: "p1",
        exhausted: true,
        damage: 0,
      });
    }
    expect(game.state.cards[original]).toMatchObject({ defId: "model", damage: 2 });
    assertConservation(game.state);
  });

  it("keeps granted keywords on the copy already on the board and leaves them off a later copy", () => {
    const game = scenario(
      {
        p1: { hand: ["spell"], base: ["model"], mainDeck: ["spell"] },
        p2: { mainDeck: ["spell"] },
      },
      { ...TOKEN_DEFINITIONS, spell: spell("spell"), model: model() },
      [
        {
          name: "spell",
          abilities: [],
          effect: {
            kind: "sequence",
            steps: [
              {
                kind: "choose",
                filter: { type: "unit", controller: "friendly", location: "base" },
                count: { exact: 1 },
                bind: "model",
              },
              {
                kind: "createToken",
                token: "Reflection",
                count: 1,
                location: "base",
                copyFrom: { bound: "model" },
                bind: "first",
                keywords: [{ id: "temporary" }],
              },
              {
                kind: "createToken",
                token: "Reflection",
                count: 1,
                location: "base",
                copyFrom: { bound: "first" },
                bind: "second",
              },
            ],
          },
        },
      ],
    );
    resolveSpell(game);
    const [, first, second] = game.state.players.p1.base;
    expect(keywordsOf(game.state, game.defs, first!)).toContainEqual({ id: "temporary" });
    expect(keywordsOf(game.state, game.defs, second!)).not.toContainEqual({ id: "temporary" });
    expect(game.state.cards[first!]!.defId).toBe("model");
    expect(game.state.cards[second!]!.defId).toBe("model");
    assertConservation(game.state);
  });

  it("is deterministic and does nothing when no copy source is on the board", () => {
    const run = () =>
      scenario(
        {
          p1: { hand: ["spell"], mainDeck: ["spell"] },
          p2: { mainDeck: ["spell"] },
        },
        { ...TOKEN_DEFINITIONS, spell: spell("spell"), model: model() },
        [
          {
            name: "spell",
            abilities: [],
            effect: {
              kind: "sequence",
              steps: [
                {
                  kind: "createToken",
                  token: "Reflection",
                  count: 1,
                  location: "base",
                  bind: "reflection",
                },
                {
                  kind: "copyTraits",
                  target: { bound: "reflection" },
                  from: { type: "unit", controller: "friendly" },
                },
              ],
            },
          },
        ],
      );
    const first = run();
    const second = run();
    resolveSpell(first);
    resolveSpell(second);
    const reflection = first.state.players.p1.base[0]!;
    expect(first.state.cards[reflection]).toMatchObject({
      defId: "token:Reflection",
      token: true,
    });
    expect(hashState(first.state)).toBe(hashState(second.state));
    assertConservation(first.state);
  });
});
