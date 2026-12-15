import { describe, expect, it } from "vitest";
import { findCatalogCard } from "@/lib/sim/cards/catalog";
import { TOKEN_DEFINITIONS } from "@/lib/sim/cards/tokens";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import {
  applyIntent,
  cardInstanceId,
  createGame,
  DEFAULT_RULES,
  getMight,
  hasKeyword,
  hashState,
  IllegalIntentError,
  keywordValue,
  legalIntents,
  moveCard,
  prospectiveCost,
  replay,
  SEATS,
  type CardDefinition,
  type CardDefinitionMap,
  type IntentInput,
} from "@/lib/sim/engine";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import { scenario } from "./harness";

const NAMES = [
  "Battering Ram",
  "Rhasa the Sunderer",
  "Sky Splitter",
  "Plaza Guardian",
  "Baccai Sandspinner",
  "Frostcoat Mother",
  "Production Surge",
  "Defy",
  "Concentrate",
] as const;

const card = (name: (typeof NAMES)[number]): CardDefinition =>
  toCardDefinition(findCatalogCard(name)!, CARD_OVERRIDES);

const cards = Object.fromEntries(NAMES.map((name) => [card(name).id, card(name)]));
const rune = toCardDefinition(findCatalogCard("Fury Rune")!, CARD_OVERRIDES);
const calmRune = toCardDefinition(findCatalogCard("Calm Rune")!, CARD_OVERRIDES);

const unit = (id: string, might: number): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might,
  tags: [],
});
const freeUnit = unit("free-unit", 1);
const bigUnit = unit("big-unit", 7);
const midUnit = unit("mid-unit", 4);
const foeUnit = unit("foe-unit", 9);
const threeUnit: CardDefinition = { ...unit("three-unit", 2), energyCost: 3 };

const gear: CardDefinition = {
  id: "test-gear",
  name: "Test Gear",
  type: "gear",
  domains: ["mind"],
  energyCost: 1,
  powerCost: [],
  tags: [],
};

const spell = (
  id: string,
  energyCost: number,
  powerCost: readonly ("fury" | "calm" | "mind")[] = [],
): CardDefinition => ({
  id,
  name: id,
  type: "spell",
  domains: ["fury"],
  energyCost,
  powerCost,
  tags: [],
  effect: { kind: "draw", amount: 1 },
});

const toll: CardDefinition = {
  ...unit("toll", 2),
  abilities: [
    {
      id: "tax",
      kind: "passive",
      effects: [
        {
          affects: { player: "opponent" },
          op: { kind: "modifyCost", increase: { energy: 1 } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};

const ignoreEnergy: CardDefinition = {
  id: "ignore-energy",
  name: "Ignore Energy",
  type: "unit",
  domains: ["fury"],
  energyCost: 4,
  powerCost: ["fury"],
  might: 2,
  tags: [],
  abilities: [
    {
      id: "fromTrash",
      kind: "passive",
      zone: "trash",
      effects: [
        {
          affects: "self",
          op: { kind: "permission", fromZone: "trash" },
          duration: "permanent",
        },
        {
          affects: "self",
          op: { kind: "modifyCost", ignore: { energy: true } },
          duration: "permanent",
        },
      ],
    },
  ],
};

const defs: CardDefinitionMap = {
  ...TOKEN_DEFINITIONS,
  ...cards,
  ...Object.fromEntries(
    [
      rune,
      calmRune,
      freeUnit,
      bigUnit,
      midUnit,
      foeUnit,
      threeUnit,
      gear,
      toll,
      ignoreEnergy,
      spell("cost-4-one-power", 4, ["fury"]),
      spell("cost-4-no-power", 4, []),
      spell("cost-5-one-power", 5, ["fury"]),
      spell("cost-4-two-power", 4, ["fury", "fury"]),
    ].map((definition) => [definition.id, definition]),
  ),
};

type Game = ReturnType<typeof makeGame>;
const makeGame = (setup: Parameters<typeof scenario>[0]) => scenario(setup, defs, []);

const energy = (game: Game, seat: "p1" | "p2" = "p1") => game.state.runePools[seat].energy;
const handId = (game: Game, seat: "p1" | "p2", defId: string) =>
  game.state.players[seat].hand.find((id) => game.state.cards[id]!.defId === defId)!;

function rejectionOf(run: () => unknown): IllegalIntentError {
  try {
    run();
  } catch (error) {
    if (error instanceof IllegalIntentError) return error;
    throw error;
  }
  throw new Error("The intent was accepted");
}

/** Passes Priority until the chain is empty. */
function resolveChain(game: Game) {
  let guard = 0;
  while (game.state.chain.items.length > 0 && guard < 30) {
    guard += 1;
    const priority = game.state.chain.priority;
    if (priority === null) throw new Error("No priority while the chain is not empty");
    game.apply({ type: "passPriority", seat: priority });
  }
  expect(game.state.chain.items).toEqual([]);
}

describe("Card scripts", () => {
  it("all nine cards are in the registry and load with real definitions", () => {
    for (const name of NAMES) expect(card(name).name).toBe(name);
  });
});

describe("Battering Ram", () => {
  const ram = card("Battering Ram");

  it("costs [1] less for each card played this turn", () => {
    const game = makeGame({
      p1: { hand: [ram.id, ...Array(3).fill(freeUnit.id)] },
    });
    game.edit((draft) => void (draft.runePools.p1.energy = 5));
    for (let i = 0; i < 3; i += 1) game.play(freeUnit.id);
    expect(game.state.finalizedThisTurn.p1).toHaveLength(3);
    game.play(ram.id);
    expect(energy(game)).toBe(3); // paid 5 - 3
    expect(game.state.players.p1.base.some((id) => game.state.cards[id]!.defId === ram.id)).toBe(
      true,
    );
  });

  it("never goes below its minimum of [1]", () => {
    const game = makeGame({
      p1: { hand: [ram.id, ...Array(7).fill(freeUnit.id)] },
    });
    game.edit((draft) => void (draft.runePools.p1.energy = 1));
    for (let i = 0; i < 7; i += 1) game.play(freeUnit.id);
    game.play(ram.id);
    expect(energy(game)).toBe(0); // paid the minimum 1, not 0
  });
});

describe("Rhasa the Sunderer", () => {
  const rhasa = card("Rhasa the Sunderer");

  it("costs [1] less for each card in your trash", () => {
    const game = makeGame({
      p1: { hand: [rhasa.id], mainDeck: Array(10).fill(freeUnit.id) },
    });
    game.edit((draft) => {
      for (let i = 0; i < 4; i += 1) {
        const id = cardInstanceId(`trash${i}`);
        draft.cards[id] = {
          id,
          defId: freeUnit.id,
          owner: "p1",
          controller: "p1",
          exhausted: false,
          damage: 0,
          damageBy: {},
          lastDamage: null,
        };
        draft.players.p1.trash.push(id);
      }
      draft.runePools.p1.energy = 10;
      draft.runePools.p1.power.chaos = 1;
    });
    game.play(rhasa.id);
    expect(energy(game)).toBe(4); // paid 10 - 4
    expect(game.state.runePools.p1.power.chaos ?? 0).toBe(0);
  });

  it("has no minimum below [0]: with enough trash only the Power is left", () => {
    const game = makeGame({
      p1: { hand: [rhasa.id], mainDeck: Array(10).fill(freeUnit.id) },
    });
    game.edit((draft) => {
      for (let i = 0; i < 10; i += 1) {
        const id = cardInstanceId(`trash${i}`);
        draft.cards[id] = {
          id,
          defId: freeUnit.id,
          owner: "p1",
          controller: "p1",
          exhausted: false,
          damage: 0,
          damageBy: {},
          lastDamage: null,
        };
        draft.players.p1.trash.push(id);
      }
      draft.runePools.p1.energy = 0;
      draft.runePools.p1.power.chaos = 1;
    });
    game.play(rhasa.id);
    expect(game.state.players.p1.base.some((id) => game.state.cards[id]!.defId === rhasa.id)).toBe(
      true,
    );
  });
});

describe("Sky Splitter", () => {
  const splitter = card("Sky Splitter");

  it("reduces its Energy cost by the highest Might among friendly units only", () => {
    const game = makeGame({
      p1: { hand: [splitter.id], base: [bigUnit.id, midUnit.id] },
      p2: { base: [foeUnit.id] },
    });
    const foe = game.state.players.p2.base[0]!;
    game.edit((draft) => {
      moveCard(draft, foe, { zone: "battlefield", battlefield: 0, slot: "units" });
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.fury = 1;
    });
    game.play(splitter.id);
    resolveChain(game);
    expect(energy(game)).toBe(0); // 8 - 7 (not 9 from the enemy unit)
    expect(game.state.cards[foe]!.damage).toBe(5);
  });

  it("costs its full [8] with no friendly unit on the board", () => {
    const game = makeGame({ p1: { hand: [splitter.id] } });
    const id = handId(game, "p1", splitter.id);
    expect(
      prospectiveCost(game.state, "p1", id, defs[splitter.id]!, game.defs, DEFAULT_RULES)?.energy,
    ).toBe(8);
  });
});

describe("Plaza Guardian", () => {
  const guardian = card("Plaza Guardian");

  it("costs [1] less for each gear you control, not the opponent's, and has Deflect", () => {
    const game = makeGame({
      p1: { hand: [guardian.id], base: [gear.id, gear.id, gear.id] },
      p2: { base: [gear.id] },
    });
    const id = handId(game, "p1", guardian.id);
    expect(hasKeyword(game.state, defs, id, "deflect")).toBe(true);
    game.edit((draft) => void (draft.runePools.p1.energy = 7));
    game.play(guardian.id);
    expect(energy(game)).toBe(0); // 10 - 3
  });
});

describe("Baccai Sandspinner", () => {
  const baccai = card("Baccai Sandspinner");

  function activate(runes: number) {
    const game = makeGame({
      p1: { base: [baccai.id], runes: Array(runes).fill(rune.id) },
    });
    const sourceId = game.state.players.p1.base[0]!;
    const intent = legalIntents(game.state, "p1", game.defs).find(
      (candidate) =>
        candidate.type === "activateAbility" &&
        candidate.sourceId === sourceId &&
        candidate.abilityId === "kw:empower:0",
    );
    expect(intent).toBeDefined();
    game.apply(intent!);
    const spent = game.state.players.p1.base.filter(
      (id) => game.state.cards[id]!.defId === rune.id && game.state.cards[id]!.exhausted,
    );
    return { game, sourceId, spent: spent.length };
  }

  it("costs [3] less with 4 or fewer runes, via legalIntents and the real intent", () => {
    const { game, sourceId, spent } = activate(4);
    expect(spent).toBe(2); // 5 - 3
    resolveChain(game);
    expect(game.state.cards[sourceId]!.empowered).toBe(true);
    expect(
      hasKeyword(game.state, game.defs, sourceId, "deflect", DEFAULT_RULES.effectProviders),
    ).toBe(true);
    expect(
      keywordValue(game.state, game.defs, sourceId, "assault", DEFAULT_RULES.effectProviders),
    ).toBe(2);
  });

  it("costs its full [5] with 5 runes", () => {
    const { spent } = activate(5);
    expect(spent).toBe(5);
  });
});

describe("Frostcoat Mother", () => {
  const mother = card("Frostcoat Mother");

  it("costs [1] less per rune you control and gets +3 Might when Empowered", () => {
    const game = makeGame({
      p1: { base: [mother.id], runes: Array(8).fill(rune.id) },
    });
    const sourceId = game.state.players.p1.base[0]!;
    const intent = legalIntents(game.state, "p1", game.defs).find(
      (candidate) =>
        candidate.type === "activateAbility" &&
        candidate.sourceId === sourceId &&
        candidate.abilityId === "kw:empower:0",
    );
    expect(intent).toBeDefined();
    game.apply(intent!);
    const spent = game.state.players.p1.base.filter(
      (id) => game.state.cards[id]!.defId === rune.id && game.state.cards[id]!.exhausted,
    );
    expect(spent).toHaveLength(4); // 12 - 8
    resolveChain(game);
    expect(game.state.cards[sourceId]!.empowered).toBe(true);
    expect(getMight(game.state, game.defs, sourceId, DEFAULT_RULES.effectProviders)).toBe(6);
  });
});

describe("Production Surge", () => {
  const surge = card("Production Surge");

  it("costs [2] less with a Mech, plays a 3 Might Mech token to base and draws 1", () => {
    const game = makeGame({
      p1: { hand: [surge.id], base: [card("Plaza Guardian").id], mainDeck: [freeUnit.id] },
    });
    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
      draft.runePools.p1.power.mind = 1;
    });
    game.play(surge.id);
    resolveChain(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.mind ?? 0).toBe(0);
    const mech = game.state.players.p1.base.find(
      (id) => game.state.cards[id]!.defId === "token:Mech",
    );
    expect(mech).toBeDefined();
    expect(game.defs["token:Mech"]).toMatchObject({ might: 3, tags: ["Mech"] });
    expect(game.state.players.p1.hand.map((id) => game.state.cards[id]!.defId)).toEqual([
      freeUnit.id,
    ]);
  });

  it("costs its full [4] without a Mech", () => {
    const game = makeGame({ p1: { hand: [surge.id] } });
    const id = handId(game, "p1", surge.id);
    expect(
      prospectiveCost(game.state, "p1", id, defs[surge.id]!, game.defs, DEFAULT_RULES)?.energy,
    ).toBe(4);
  });
});

describe("Defy", () => {
  const defy = card("Defy");

  function reaction(target: string) {
    const game = makeGame({
      p1: { hand: [target] },
      p2: { hand: [defy.id] },
    });
    game.edit((draft) => {
      draft.runePools.p1.energy = 10;
      draft.runePools.p1.power.fury = 3;
      draft.runePools.p2.energy = 1;
      draft.runePools.p2.power.calm = 1;
      draft.players.p1.mainDeck = [];
    });
    game.play(target, { seat: "p1" });
    game.apply({ type: "passPriority", seat: "p1" });
    return game;
  }

  it.each(["cost-4-one-power", "cost-4-no-power"])(
    "counter a spell that costs no more than [4] and no more than [A]: %s",
    (target) => {
      const game = reaction(target);
      game.play(defy.id, { seat: "p2" });
      resolveChain(game);
      expect(game.state.players.p2.trash.map((id) => game.state.cards[id]!.defId)).toEqual([
        defy.id,
      ]);
      expect(game.state.players.p1.hand).toEqual([]); // countered before its draw 1
    },
  );

  it.each(["cost-5-one-power", "cost-4-two-power"])(
    "rejects a spell outside the cost limits: %s",
    (target) => {
      const game = reaction(target);
      expect(rejectionOf(() => game.play(defy.id, { seat: "p2" })).code).toBe("no_legal_targets");
    },
  );
});

describe("Concentrate", () => {
  const concentrate = card("Concentrate");

  function priceAt(xp: number) {
    const game = makeGame({
      p1: { hand: [concentrate.id], mainDeck: [freeUnit.id, freeUnit.id] },
    });
    game.edit((draft) => void (draft.players.p1.xp = xp));
    const id = handId(game, "p1", concentrate.id);
    return prospectiveCost(game.state, "p1", id, defs[concentrate.id]!, game.defs, DEFAULT_RULES)
      ?.energy;
  }

  it("costs [5], [3] at Level 6 and [1] at Level 11 (instead of stacking to [0])", () => {
    expect([0, 5, 6, 10, 11, 20].map(priceAt)).toEqual([5, 5, 3, 3, 1, 1]);
  });

  it("plays for [1] at Level 11 and draws 2", () => {
    const game = makeGame({
      p1: { hand: [concentrate.id], mainDeck: [freeUnit.id, freeUnit.id] },
    });
    game.edit((draft) => {
      draft.players.p1.xp = 11;
      draft.runePools.p1.energy = 1;
    });
    game.play(concentrate.id);
    resolveChain(game);
    expect(energy(game)).toBe(0);
    expect(game.state.players.p1.hand).toHaveLength(2);
  });

  it("is not playable with [2] at Level 6", () => {
    const game = makeGame({
      p1: { hand: [concentrate.id], mainDeck: [freeUnit.id, freeUnit.id] },
    });
    game.edit((draft) => {
      draft.players.p1.xp = 6;
      draft.runePools.p1.energy = 2;
    });
    expect(rejectionOf(() => game.play(concentrate.id)).code).toBe("cannot_pay_cost");
  });
});

describe("partial ignore and opponent increases", () => {
  it("plays a card from the trash ignoring only its Energy cost (356.1.b.2)", () => {
    const game = makeGame({ p1: { hand: [ignoreEnergy.id] } });
    game.edit((draft) => {
      moveCard(draft, draft.players.p1.hand[0]!, { zone: "trash", seat: "p1" });
      draft.runePools.p1.energy = 0;
      draft.runePools.p1.power.fury = 1;
    });
    const trashed = game.state.players.p1.trash[0]!;
    game.apply({ type: "playCard", seat: "p1", cardId: trashed });
    expect(game.state.runePools.p1.power.fury ?? 0).toBe(0);
    expect(
      game.state.players.p1.base.some((id) => game.state.cards[id]!.defId === ignoreEnergy.id),
    ).toBe(true);
  });

  it("an opponent's passive raises the cost by [1] (356.3)", () => {
    const game = makeGame({
      p1: { hand: [threeUnit.id] },
      p2: { base: [toll.id] },
    });
    game.edit((draft) => void (draft.runePools.p1.energy = 4));
    game.play(threeUnit.id);
    expect(energy(game)).toBe(0); // 3 + 1
    const poor = makeGame({ p1: { hand: [threeUnit.id] }, p2: { base: [toll.id] } });
    poor.edit((draft) => void (draft.runePools.p1.energy = 3));
    expect(rejectionOf(() => poor.play(threeUnit.id)).code).toBe("cannot_pay_cost");
  });
});

describe("replay", () => {
  it("replays the new cost cards to the same final hash", () => {
    const ram = card("Battering Ram");
    const replayDefs: CardDefinitionMap = { ...DECK_DEFS, ...defs };
    const deck = {
      legend: "a-legend",
      champion: "a-champion",
      mainDeck: Array(10).fill(ram.id),
      runeDeck: Array(12).fill("a-rune-fury"),
      battlefields: ["a-bf-1", "a-bf-2", "a-bf-3"],
    };
    const config = { seed: 17, mode: "duel" as const, players: { p1: deck, p2: deck } };
    let state = createGame(config, replayDefs);
    const log: IntentInput[] = [];
    let played = false;
    for (let step = 0; step < 300 && !played; step += 1) {
      const seat = SEATS.find((candidate) =>
        legalIntents(state, candidate, replayDefs).some((intent) => intent.type !== "concede"),
      )!;
      const options = legalIntents(state, seat, replayDefs).filter(
        (intent) => intent.type !== "concede",
      );
      const pick =
        options.find((intent) => intent.type === "mulligan") ??
        options.find((intent) => intent.type === "startGame") ??
        options.find((intent) => intent.type === "decide") ??
        options.find((intent) => intent.type === "playCard") ??
        options.find((intent) => intent.type === "activateRune" && intent.ability === "exhaust") ??
        options.find((intent) => intent.type === "endTurn");
      if (!pick) break;
      log.push(pick);
      state = applyIntent(state, pick, replayDefs).state;
      if (pick.type === "playCard") played = true;
    }
    expect(played).toBe(true);
    const once = replay(config, log, replayDefs);
    const twice = replay(config, log, replayDefs);
    expect(hashState(once.state)).toBe(hashState(state));
    expect(hashState(twice.state)).toBe(hashState(once.state));
  });
});
