import { describe, expect, it } from "vitest";
import { botInput, botRng, evaluate, heuristicBot } from "@/lib/sim/ai";
import { TOKEN_DEFINITIONS } from "@/lib/sim/cards/tokens";
import {
  DEFAULT_RULES,
  createGame,
  type CardDefinition,
  type CardDefinitionMap,
  type GameConfigInput,
  type GameState,
} from "@/lib/sim/engine";
import { DECK_B, DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import { buildState } from "../engine/fixtures/build-state";

const unitGear: CardDefinition = {
  ...DECK_DEFS["a-gear"]!,
  id: "unit-gear",
  name: "unit-gear",
  might: 3,
  unitGear: true,
};

const tokenSpell: CardDefinition = {
  ...DECK_DEFS["a-spell"]!,
  id: "token-spell",
  name: "token-spell",
  energyCost: 1,
  effect: { kind: "createToken", token: "Recruit", count: 2, location: "base" },
};

const plainUnit: CardDefinition = {
  ...DECK_DEFS["a-unit-2"]!,
  id: "plain-unit",
  name: "plain-unit",
  energyCost: 2,
  powerCost: [],
  might: 2,
};

const triggerUnit: CardDefinition = {
  ...DECK_DEFS["a-unit-2"]!,
  id: "trigger-unit",
  name: "trigger-unit",
  energyCost: 2,
  powerCost: [],
  might: 2,
  abilities: [
    {
      id: "onPlayRecruit",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "playToken", token: "Recruit", count: 2, location: "base" },
    },
  ],
};

const keepThree: CardDefinition = {
  ...DECK_DEFS["a-unit-2"]!,
  id: "keep-three",
  name: "keep-three",
  energyCost: 3,
  powerCost: [],
  might: 3,
};

const dropFive: CardDefinition = {
  ...DECK_DEFS["a-unit-2"]!,
  id: "drop-five",
  name: "drop-five",
  energyCost: 5,
  powerCost: [],
  might: 5,
};

const defs: CardDefinitionMap = {
  ...DECK_DEFS,
  ...TOKEN_DEFINITIONS,
  [unitGear.id]: unitGear,
  [tokenSpell.id]: tokenSpell,
  [plainUnit.id]: plainUnit,
  [triggerUnit.id]: triggerUnit,
  [keepThree.id]: keepThree,
  [dropFive.id]: dropFive,
};

function choose(state: GameState, seat: "p1" | "p2" = "p1") {
  const input = botInput(state, seat, defs, { rng: botRng(1, seat, state.seq) });
  return { input, intent: heuristicBot.choose(input) };
}

describe("#1254: the bot values tournament-deck plans when piloting", () => {
  it("counts a Unit-Gear as a unit in the MCTS board evaluation", () => {
    const initial = buildState({ p1: { base: [unitGear.id] } });
    const gearId = initial.players.p1.base[0]!;
    const withoutBase: GameState = {
      ...initial,
      players: {
        ...initial.players,
        p1: { ...initial.players.p1, base: [] },
      },
    };
    const withGear: GameState = {
      ...withoutBase,
      battlefields: [
        { ...withoutBase.battlefields[0]!, units: [gearId], controller: "p1" },
        withoutBase.battlefields[1]!,
      ],
    };
    const empty: GameState = {
      ...withoutBase,
      battlefields: [
        { ...withoutBase.battlefields[0]!, controller: "p1" },
        withoutBase.battlefields[1]!,
      ],
    };
    expect(evaluate(withGear, "p1", defs, DEFAULT_RULES)).toBeGreaterThan(
      evaluate(empty, "p1", defs, DEFAULT_RULES),
    );
    const plainGearDefs = { ...defs, [unitGear.id]: { ...unitGear, unitGear: undefined } };
    expect(evaluate(withGear, "p1", plainGearDefs, DEFAULT_RULES)).toBe(
      evaluate(empty, "p1", defs, DEFAULT_RULES),
    );
  });

  it("plays a spell that creates tokens instead of ending the turn", () => {
    const state = buildState({
      p1: {
        hand: [tokenSpell.id],
        mainDeck: ["a-unit-1"],
        runes: ["a-rune-fury"],
      },
    });
    expect(choose(state).intent).toMatchObject({
      type: "playCard",
      seat: "p1",
      cardId: state.players.p1.hand[0],
    });
  });

  it("prefers a unit with a play trigger over a vanilla unit of the same cost and Might", () => {
    const initial = buildState({
      p1: {
        hand: [plainUnit.id, triggerUnit.id],
        mainDeck: ["a-unit-1"],
        runes: ["a-rune-fury", "a-rune-fury"],
      },
    });
    const triggerId = initial.players.p1.hand[1]!;
    expect(choose(initial).intent).toMatchObject({
      type: "playCard",
      seat: "p1",
      cardId: triggerId,
    });
  });

  it("mulligans a 5-cost unit while keeping 3-cost units", () => {
    const config: GameConfigInput = {
      seed: 1,
      mode: "duel",
      players: {
        p1: {
          legend: "a-legend",
          champion: "a-champion",
          mainDeck: [
            ...Array<string>(10).fill(keepThree.id),
            ...Array<string>(10).fill(dropFive.id),
          ],
          runeDeck: Array<string>(12).fill("a-rune-fury"),
          battlefields: ["a-bf-1", "a-bf-2", "a-bf-3"],
        },
        p2: DECK_B,
      },
    };
    const state = createGame(config, defs);
    const expensiveIds = state.players.p1.hand.filter(
      (id) => state.cards[id]?.defId === dropFive.id,
    );
    expect(expensiveIds.length).toBeGreaterThan(0);
    const { input, intent } = choose(state);
    expect(input.legal.some((legal) => legal.type === "mulligan")).toBe(true);
    expect(intent).toMatchObject({ type: "mulligan", seat: "p1", cardIds: expensiveIds });
  });
});
