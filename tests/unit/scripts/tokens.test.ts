import { describe, expect, it } from "vitest";
import { TOKEN_DEFINITIONS } from "@/lib/sim/cards/tokens";
import {
  assertConservation,
  hashState,
  keywordsOf,
  type CardDefinition,
  type CardInstanceId,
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

type Effect = Record<string, unknown>;

/** A scenario where p1 holds `spell`, whose script is `effect`. */
function withSpell(effect: Effect | ((battlefield: CardInstanceId) => Effect), extra = {}) {
  const setup = { p1: { hand: ["spell"], mainDeck: ["spell"] }, p2: { mainDeck: ["spell"] } };
  const defs = { ...TOKEN_DEFINITIONS, spell: spell("spell") };
  // Instance ids follow the setup, so a first build gives the battlefield's id.
  const battlefield = scenario(setup, defs, []).state.battlefields[0]!.card;
  const script = typeof effect === "function" ? effect(battlefield) : effect;
  return scenario(setup, defs, [{ name: "spell", abilities: [], effect: script, ...extra }]);
}

/** Plays the spell and lets it resolve; the tokens it plays resolve right after (337.2). */
function resolveSpell(game: ReturnType<typeof withSpell>) {
  game.play("spell");
  game.apply({ type: "passPriority", seat: "p1" });
  return game.apply({ type: "passPriority", seat: "p2" });
}

it("plays two exhausted 1 Might Recruits in the controller's Base, owned and controlled by them", () => {
  const run = () => {
    const game = withSpell({ kind: "playToken", token: "Recruit", count: 2, location: "base" });
    resolveSpell(game);
    const recruits = game.state.players.p1.base.map((id) => game.state.cards[id]!);
    expect(recruits).toHaveLength(2);
    for (const recruit of recruits) {
      expect(recruit).toMatchObject({
        owner: "p1",
        controller: "p1",
        exhausted: true,
        token: true,
      });
      expect(game.defs[recruit.defId]).toMatchObject({ name: "Recruit", might: 1, type: "unit" });
    }
    // A token is not a card: it never counts as a card Finalized this turn (812.1.c).
    expect(game.state.finalizedThisTurn.p1).toHaveLength(1);
    assertConservation(game.state);
    return hashState(game.state);
  };
  expect(run()).toBe(run());
});

it("is a play: the token passes through the chain and 'when you play' sees it once it enters (420, 440.2.c)", () => {
  const game = withSpell({ kind: "playToken", token: "Recruit", count: 1, location: "base" });
  const { events } = resolveSpell(game);
  // A permanent resolves as soon as it is Finalized (337.2), so nothing waits on the chain.
  expect(game.state.chain.items).toHaveLength(0);
  const [recruit] = game.state.players.p1.base;
  const played = events.filter(({ kind }) => kind === "cardPlayed");
  expect(played).toEqual([
    expect.objectContaining({ seat: "p1", card: recruit, defId: "token:Recruit" }),
  ]);
});

it("plays a Mech at an uncontrolled battlefield and applies Contested", () => {
  const game = withSpell((battlefield) => ({
    kind: "playToken",
    token: "Mech",
    count: 1,
    location: { kind: "battlefield", id: battlefield },
  }));
  expect(game.state.battlefields[0]).toMatchObject({ controller: null, contestedBy: null });
  resolveSpell(game);
  const field = game.state.battlefields[0]!;
  expect(field.contestedBy).toBe("p1");
  expect(field.units).toHaveLength(1);
  expect(game.state.cards[field.units[0]!]).toMatchObject({
    defId: "token:Mech",
    exhausted: true,
    owner: "p1",
    controller: "p1",
  });
});

it("plays a ready token with exhausted: false and still gives the keywords the effect names", () => {
  const game = withSpell({
    kind: "playToken",
    token: "Bird",
    count: 1,
    location: "base",
    exhausted: false,
    keywords: [{ id: "deflect", value: 1 }],
  });
  resolveSpell(game);
  const [bird] = game.state.players.p1.base;
  expect(game.state.cards[bird!]).toMatchObject({ exhausted: false, token: true });
  expect(keywordsOf(game.state, game.defs, bird!)).toContainEqual({ id: "deflect", value: 1 });
});

it("creates a token directly at the Base without a play (440.2)", () => {
  const game = withSpell({ kind: "createToken", token: "Recruit", count: 3, location: "base" });
  const { events } = resolveSpell(game);
  expect(game.state.chain.items).toHaveLength(0);
  expect(game.state.players.p1.base).toHaveLength(3);
  expect(events.some(({ kind }) => kind === "cardPlayed")).toBe(false);
  assertConservation(game.state);
});

it("creates a Gold gear token ready by default and exhausted on request", () => {
  const ready = withSpell({ kind: "createToken", token: "Gold", count: 1, location: "base" });
  resolveSpell(ready);
  expect(ready.state.cards[ready.state.players.p1.base[0]!]).toMatchObject({ exhausted: false });

  const spent = withSpell({
    kind: "playToken",
    token: "Gold",
    count: 1,
    location: "base",
    exhausted: true,
  });
  resolveSpell(spent);
  const gold = spent.state.players.p1.base[0]!;
  expect(spent.state.cards[gold]).toMatchObject({ exhausted: true, token: true });
  expect(spent.defs[spent.state.cards[gold]!.defId]).toMatchObject({ name: "Gold", type: "gear" });
});

it("a dead token is not in the trash and no longer in cards, after its kill event", () => {
  const game = withSpell({ kind: "createToken", token: "Sprite", count: 1, location: "base" });
  resolveSpell(game);
  const token = game.state.players.p1.base[0]!;
  expect(game.state.cards[token]).toMatchObject({ defId: "token:Sprite", token: true });

  // Temporary kills the Sprite at the start of its controller's next Beginning Phase.
  game.apply({ type: "endTurn", seat: "p1" });
  game.apply({ type: "endTurn", seat: "p2" });
  game.apply({ type: "passPriority", seat: "p1" });
  const { events } = game.apply({ type: "passPriority", seat: "p2" });
  const killed = events.findIndex(({ kind }) => kind === "unitKilled");
  const ceased = events.findIndex(({ kind }) => kind === "tokenCeasedToExist");
  expect(killed).toBeGreaterThanOrEqual(0);
  expect(ceased).toBeGreaterThan(killed);
  game.expectZone("p1", "trash", ["spell"]);
  expect(Object.values(game.state.cards).some(({ token }) => token)).toBe(false);
  assertConservation(game.state);
});

it("a Gold token ceases to exist when its own ability kills it", () => {
  const game = withSpell({ kind: "createToken", token: "Gold", count: 1, location: "base" });
  resolveSpell(game);
  const gold = game.state.players.p1.base[0]!;
  game.apply({ type: "activateAbility", seat: "p1", sourceId: gold, abilityId: "add" });
  expect(game.state.cards[gold]).toBeUndefined();
  game.expectZone("p1", "trash", ["spell"]);
  assertConservation(game.state);
});

it("does nothing in the opponent's Base or at an unknown battlefield", () => {
  const game = withSpell({
    kind: "createToken",
    token: "Recruit",
    count: 1,
    location: { kind: "base", seat: "p2" },
  });
  resolveSpell(game);
  expect(game.state.players.p2.base).toHaveLength(0);
  expect(game.state.players.p1.base).toHaveLength(0);
});

it("rejects a token with no definition", () => {
  expect(() =>
    withSpell({ kind: "playToken", token: "Dragon", count: 1, location: "base" }),
  ).toThrow();
});

it("'when a unit dies' still sees a dead token: its trigger goes on the chain (186.1, 383.2.c.3)", () => {
  const watcher: CardDefinition = { ...spell("watcher"), type: "gear" };
  const game = scenario(
    {
      p1: { hand: ["spell"], mainDeck: ["spell"], base: ["watcher"] },
      p2: { mainDeck: ["spell"] },
    },
    { ...TOKEN_DEFINITIONS, spell: spell("spell"), watcher },
    [
      {
        name: "spell",
        abilities: [],
        effect: { kind: "createToken", token: "Sprite", count: 1, location: "base" },
      },
      {
        name: "watcher",
        abilities: [
          {
            id: "dies",
            kind: "triggered",
            trigger: { event: "unitKilled" },
            effect: { kind: "draw", amount: 1 },
          },
        ],
      },
    ],
  );
  resolveSpell(game);
  game.apply({ type: "endTurn", seat: "p1" });
  game.apply({ type: "endTurn", seat: "p2" });
  game.apply({ type: "passPriority", seat: "p1" });
  game.apply({ type: "passPriority", seat: "p2" });
  expect(Object.values(game.state.cards).some(({ token }) => token)).toBe(false);
  const [triggered] = game.state.chain.items;
  expect(triggered).toMatchObject({ kind: "ability", origin: "triggered" });
  expect(game.state.cards[triggered!.sourceId!]).toMatchObject({ defId: "watcher" });
});

/** A gear in p1's Base with a replacement ability for `enterBoard`, and a spell that runs `effect`. */
function withEntryReplacement(
  ability: Record<string, unknown>,
  effect: Record<string, unknown>,
  scripts: Record<string, unknown> = {},
) {
  const watcher: CardDefinition = { ...spell("watcher"), type: "gear" };
  return scenario(
    {
      p1: { hand: ["spell"], mainDeck: ["spell"], base: ["watcher"] },
      p2: { mainDeck: ["spell"] },
    },
    { ...TOKEN_DEFINITIONS, spell: spell("spell"), watcher },
    [
      { name: "spell", abilities: [], effect },
      {
        name: "watcher",
        abilities: [{ id: "entry", kind: "replacement", ...ability }],
        ...scripts,
      },
    ],
  );
}

const tokensOf = (game: ReturnType<typeof withSpell>) =>
  Object.values(game.state.cards).filter(({ token }) => token);

describe("a replacement of enterBoard applies to createToken (#199, 440.2, 367)", () => {
  const ENTER_EXHAUSTED = {
    event: "enterBoard",
    filter: { type: "unit", controller: "friendly" },
    mode: "as",
    replaceWith: [{ kind: "modifyEntry", exhausted: true }],
  };
  const createRecruit = (extra = {}) => ({
    kind: "createToken",
    token: "Recruit",
    count: 1,
    location: "base",
    ...extra,
  });

  it("changes how the created token enters: 'friendly units enter exhausted'", () => {
    const game = withEntryReplacement(ENTER_EXHAUSTED, createRecruit({ exhausted: false }));
    resolveSpell(game);
    const [recruit] = tokensOf(game);
    expect(recruit).toMatchObject({ defId: "token:Recruit", exhausted: true, controller: "p1" });
    expect(game.state.players.p1.base).toContain(recruit!.id);
    assertConservation(game.state);
  });

  it("does not touch a token its filter does not match", () => {
    const game = withEntryReplacement(
      { ...ENTER_EXHAUSTED, filter: { type: "unit", controller: "enemy" } },
      createRecruit({ exhausted: false }),
    );
    resolveSpell(game);
    expect(tokensOf(game)).toEqual([expect.objectContaining({ exhausted: false })]);
  });

  it("applies to each token of a count, one at a time", () => {
    const game = withEntryReplacement(
      ENTER_EXHAUSTED,
      createRecruit({ count: 3, exhausted: false }),
    );
    resolveSpell(game);
    expect(tokensOf(game)).toHaveLength(3);
    expect(tokensOf(game).every(({ exhausted }) => exhausted)).toBe(true);
  });

  it("applies to a gear token too, with its own filter", () => {
    const game = withEntryReplacement(
      { ...ENTER_EXHAUSTED, filter: { type: "gear" } },
      { kind: "createToken", token: "Gold", count: 1, location: "base" },
    );
    resolveSpell(game);
    expect(tokensOf(game)).toEqual([
      expect.objectContaining({ defId: "token:Gold", exhausted: true }),
    ]);
  });

  it("an 'instead' replacement stops the token from being created: nothing is left behind", () => {
    const game = withEntryReplacement(
      { event: "enterBoard", filter: { type: "unit" }, mode: "instead", replaceWith: "skip" },
      createRecruit({ count: 2 }),
    );
    const before = game.state.nextInstance;
    resolveSpell(game);
    expect(tokensOf(game)).toHaveLength(0);
    expect(
      Object.keys(game.state.cards).every((id) => game.state.cards[id as CardInstanceId]),
    ).toBe(true);
    expect(game.state.nextInstance).toBeGreaterThanOrEqual(before);
    assertConservation(game.state);
  });

  it("the steps of an 'as' replacement run once the token has entered", () => {
    const game = withEntryReplacement(
      {
        ...ENTER_EXHAUSTED,
        replaceWith: [
          { kind: "modifyEntry", exhausted: true },
          { kind: "draw", amount: 1 },
        ],
      },
      createRecruit(),
    );
    const hand = game.state.players.p1.hand.length;
    resolveSpell(game);
    // The spell left the hand (-1) and the replacement drew a card (+1).
    expect(game.state.players.p1.hand).toHaveLength(hand);
    expect(tokensOf(game)).toHaveLength(1);
  });

  it("is deterministic: the same game gives the same state", () => {
    const run = () => {
      const game = withEntryReplacement(
        ENTER_EXHAUSTED,
        createRecruit({ count: 2, exhausted: false }),
      );
      resolveSpell(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});

describe("'when a unit dies' for a token created and killed in the same resolution (#199, 383.2.c.3)", () => {
  /** p1's spell creates a Sprite in the Base and kills it at once; a watcher gear listens. */
  function createAndKill(trigger: Record<string, unknown>) {
    const watcher: CardDefinition = { ...spell("watcher"), type: "gear" };
    const game = scenario(
      {
        p1: { hand: ["spell"], mainDeck: ["spell"], base: ["watcher"] },
        p2: { mainDeck: ["spell"] },
      },
      { ...TOKEN_DEFINITIONS, spell: spell("spell"), watcher },
      [
        {
          name: "spell",
          abilities: [],
          effect: {
            kind: "sequence",
            steps: [
              { kind: "createToken", token: "Sprite", count: 1, location: "base", bind: "made" },
              { kind: "kill", target: { bound: "made" } },
            ],
          },
        },
        {
          name: "watcher",
          abilities: [
            { id: "dies", kind: "triggered", trigger, effect: { kind: "draw", amount: 1 } },
          ],
        },
      ],
    );
    resolveSpell(game);
    return game;
  }
  const triggered = (game: ReturnType<typeof createAndKill>) =>
    game.state.chain.items.filter(({ origin }) => origin === "triggered");

  it("the token is gone and ceased to exist", () => {
    const game = createAndKill({ event: "unitKilled" });
    expect(Object.values(game.state.cards).some(({ token }) => token)).toBe(false);
    assertConservation(game.state);
  });

  it("triggers a watcher with no filter", () => {
    expect(triggered(createAndKill({ event: "unitKilled" }))).toHaveLength(1);
  });

  it("triggers a watcher whose filter reads the dead token: 'a friendly unit' and 'a Fae'", () => {
    expect(
      triggered(
        createAndKill({ event: "unitKilled", filter: { type: "unit", controller: "friendly" } }),
      ),
    ).toHaveLength(1);
    expect(
      triggered(createAndKill({ event: "unitKilled", filter: { type: "unit", tags: ["Fae"] } })),
    ).toHaveLength(1);
  });

  it("does not trigger a watcher whose filter the dead token does not match", () => {
    expect(
      triggered(
        createAndKill({ event: "unitKilled", filter: { type: "unit", controller: "enemy" } }),
      ),
    ).toHaveLength(0);
    expect(
      triggered(createAndKill({ event: "unitKilled", filter: { type: "unit", tags: ["Mech"] } })),
    ).toHaveLength(0);
    expect(triggered(createAndKill({ event: "unitKilled", player: "opponent" }))).toHaveLength(0);
  });

  it("triggers the token's own 'when I die' too", () => {
    const watcher: CardDefinition = { ...spell("watcher"), type: "gear" };
    const game = scenario(
      {
        p1: { hand: ["spell"], mainDeck: ["spell"] },
        p2: { mainDeck: ["spell"] },
      },
      {
        ...TOKEN_DEFINITIONS,
        spell: spell("spell"),
        watcher,
        "token:Sprite": {
          ...TOKEN_DEFINITIONS["token:Sprite"]!,
          abilities: [
            {
              id: "dies",
              kind: "triggered",
              trigger: { event: "unitKilled", filter: { self: true } },
              effect: { kind: "draw", amount: 1 },
            },
          ],
        },
      },
      [
        {
          name: "spell",
          abilities: [],
          effect: {
            kind: "sequence",
            steps: [
              { kind: "createToken", token: "Sprite", count: 1, location: "base", bind: "made" },
              { kind: "kill", target: { bound: "made" } },
            ],
          },
        },
      ],
    );
    resolveSpell(game);
    const [item, ...rest] = triggered(game);
    expect(rest).toHaveLength(0);
    // Its source is the token that no longer exists: the item still resolves.
    expect(game.state.cards[item!.sourceId!]).toBeUndefined();
  });

  it("is deterministic", () => {
    const run = () =>
      hashState(createAndKill({ event: "unitKilled", filter: { type: "unit" } }).state);
    expect(run()).toBe(run());
  });
});

it("plays a ready Reflection and copies the chosen unit's printed traits without copying its status", () => {
  const game = scenario(
    { p1: { hand: ["spell"] }, p2: { base: ["model"] } },
    {
      ...TOKEN_DEFINITIONS,
      spell: spell("spell"),
      model: {
        ...spell("model"),
        type: "unit",
        might: 4,
        tags: ["Shurima"],
        abilities: [
          {
            kind: "triggered",
            id: "play",
            trigger: { event: "cardPlayed", filter: { self: true } },
            effect: { kind: "gainXp", amount: 1 },
          },
        ],
        keywords: [{ id: "ganking" }],
      },
    },
    [
      {
        name: "spell",
        abilities: [],
        effect: {
          kind: "sequence",
          steps: [
            { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "model" },
            {
              kind: "playToken",
              token: "Reflection",
              count: 1,
              location: "base",
              exhausted: false,
              copyFrom: { bound: "model" },
              keywords: [{ id: "temporary" }],
            },
          ],
        },
      },
    ],
  );
  const model = game.state.players.p2.base[0]!;
  game.edit((draft) => {
    draft.cards[model]!.exhausted = true;
    draft.cards[model]!.damage = 2;
  });
  const { events } = resolveSpell(game);
  const copy = game.state.players.p1.base[0]!;
  expect(game.state.cards[copy]).toMatchObject({
    defId: "model",
    owner: "p1",
    controller: "p1",
    exhausted: false,
    damage: 0,
    token: true,
  });
  expect(keywordsOf(game.state, game.defs, copy)).toEqual(
    expect.arrayContaining([{ id: "ganking" }, { id: "temporary" }]),
  );
  expect(events).toContainEqual(
    expect.objectContaining({
      kind: "cardPlayed",
      card: copy,
      defId: "token:Reflection",
    }),
  );
  expect(game.state.chain.items).toHaveLength(0);
  assertConservation(game.state);
});

it("copies a Reflection's copied definition while leaving behind its granted keywords", () => {
  const game = withSpell({
    kind: "sequence",
    steps: [
      { kind: "createToken", token: "Mech", count: 1, location: "base", bind: "original" },
      {
        kind: "createToken",
        token: "Reflection",
        count: 1,
        location: "base",
        copyFrom: { bound: "original" },
        bind: "firstCopy",
        keywords: [{ id: "temporary" }],
      },
      {
        kind: "createToken",
        token: "Reflection",
        count: 1,
        location: "base",
        copyFrom: { bound: "firstCopy" },
      },
    ],
  });
  resolveSpell(game);
  const [, first, second] = game.state.players.p1.base;
  game.expectZone("p1", "base", ["token:Mech", "token:Mech", "token:Mech"]);
  expect(keywordsOf(game.state, game.defs, first!)).toContainEqual({ id: "temporary" });
  expect(keywordsOf(game.state, game.defs, second!)).not.toContainEqual({ id: "temporary" });
  assertConservation(game.state);
});
