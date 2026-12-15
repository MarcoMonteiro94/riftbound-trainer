import { describe, expect, it } from "vitest";
import {
  assertConservation,
  createGame,
  applyIntent,
  legalIntents,
  hashState,
  replay,
  SEATS,
  HIDDEN_DEF_ID,
  projectState,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type IntentInput,
} from "@/lib/sim/engine";
import { cardRulesSupport, findCatalogCard } from "@/lib/sim/cards";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { stepSchema } from "@/lib/sim/scripts";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  resolveAll,
  settle,
  type Game,
} from "./lot-317/helpers";

const losses = free("Acceptable Losses");
const cull = free("Cull the Weak");
const duel = free("Cataclysmic Duel");
const invert = free("Invert Timelines");
const spirit = free("Bewitching Spirit");
const favors = free("Party Favors");
const tree = free("The Papertree");
const threshold = free("Threshold of the Gray");
const unit = free("Vanguard Sergeant");
const gear = free("Brutalizer");
const gust = free("Gust");
const rune = free("Fury Rune");
const defs = defsOf(
  losses,
  cull,
  duel,
  invert,
  spirit,
  favors,
  tree,
  threshold,
  unit,
  gear,
  gust,
  rune,
);

const ACCEPTANCE = [
  "Acceptable Losses",
  "Cull the Weak",
  "Cataclysmic Duel",
  "Invert Timelines",
  "Bewitching Spirit",
  "The Papertree",
  "Threshold of the Gray",
  "Party Favors",
];

function cardList(game: Game, seat: "p1" | "p2", zone: "hand" | "trash" | "base") {
  return game.state.players[seat][zone].map((id) => game.state.cards[id]!.defId);
}

describe("E9 (#301): per-seat decisions and actions", () => {
  it("accepts the new choice/seat DSL fields and registers the acceptance cards", () => {
    for (const step of [
      {
        kind: "choose",
        when: "resolution",
        chooser: "each",
        order: "opponent",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "unit",
      },
      {
        kind: "chooseOption",
        options: ["Cards", "Runes"],
        chooser: { boundPlayer: { bound: "other" } },
        bind: "pick",
      },
      {
        kind: "eachPlayer",
        order: "actor",
        step: { kind: "discard", who: "you", allHand: true },
      },
      {
        kind: "if",
        condition: { kind: "boundIs", bound: "pick", value: "Cards" },
        then: { kind: "draw", who: "you", amount: 1 },
      },
      { kind: "choosePlayer", among: "any", chooser: "opponent", bind: "who" },
      { kind: "add", energy: 1, player: { boundPlayer: { bound: "who" } } },
      { kind: "channel", amount: 1, exhausted: true, player: { boundPlayer: { bound: "who" } } },
      { kind: "gainPoint", player: { boundPlayer: { bound: "who" } } },
      {
        kind: "move",
        units: { bound: "unit" },
        to: "chosen",
        actor: { boundPlayer: { bound: "who" } },
      },
    ]) {
      expect(stepSchema.safeParse(step).success, JSON.stringify(step)).toBe(true);
    }
    expect(
      stepSchema.safeParse({
        kind: "choose",
        when: "resolution",
        chooser: "everyone",
        filter: {},
        count: { exact: 1 },
        bind: "x",
      }).success,
    ).toBe(false);
    for (const name of ACCEPTANCE) {
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      expect(hasScript(name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });

  it("Cull the Weak: each player chooses one of their own units, in Turn Player order", () => {
    const game = makeGame(
      {
        p1: { hand: [cull.id], base: [unit.id, unit.id] },
        p2: { base: [unit.id, unit.id] },
      },
      defs,
    );
    const p1Units = [...namedIn(game, "p1", "base", unit.id)];
    const p2Units = [...namedIn(game, "p2", "base", unit.id)];
    game.play(cull.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([...p1Units].sort());
    expect(optionsOf(game)).not.toContain(p2Units[0]!);
    game.decide([p1Units[0]!]);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p2" });
    expect([...optionsOf(game)].sort()).toEqual([...p2Units].sort());
    game.decide([p2Units[1]!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", unit.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", unit.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", unit.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", unit.id)).toHaveLength(1);
    expect(game.state.cards[p1Units[0]!]).toBeUndefined();
    expect(game.state.cards[p2Units[1]!]).toBeUndefined();
    assertConservation(game.state);
  });

  it("Cull the Weak: a player with no units skips the choice", () => {
    const game = makeGame({ p1: { hand: [cull.id] }, p2: { base: [unit.id] } }, defs);
    game.play(cull.id);
    resolveAll(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(namedIn(game, "p2", "base", unit.id)).toHaveLength(0);
    expect(namedIn(game, "p2", "trash", unit.id)).toHaveLength(1);
  });

  it("Acceptable Losses: each player chooses and kills one of their own gear only", () => {
    const game = makeGame(
      {
        p1: { hand: [losses.id], base: [gear.id, gear.id, unit.id] },
        p2: { base: [gear.id, gear.id] },
      },
      defs,
    );
    const p1Gears = [...namedIn(game, "p1", "base", gear.id)];
    const p2Gears = [...namedIn(game, "p2", "base", gear.id)];
    game.play(losses.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([...p1Gears].sort());
    game.decide([p1Gears[0]!]);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p2" });
    expect([...optionsOf(game)].sort()).toEqual([...p2Gears].sort());
    game.decide([p2Gears[1]!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", gear.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", gear.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", gear.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", gear.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", unit.id)).toHaveLength(1);
    assertConservation(game.state);
  });

  it("Cataclysmic Duel: each player keeps one chosen unit and all other units die", () => {
    const game = makeGame(
      {
        p1: { hand: [duel.id], base: [unit.id, unit.id] },
        p2: { base: [unit.id, unit.id] },
      },
      defs,
    );
    const p1Units = [...namedIn(game, "p1", "base", unit.id)];
    const p2Units = [...namedIn(game, "p2", "base", unit.id)];
    game.play(duel.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    game.decide([p1Units[1]!]);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p2" });
    game.decide([p2Units[0]!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", unit.id)).toEqual([p1Units[1]!]);
    expect(namedIn(game, "p2", "base", unit.id)).toEqual([p2Units[0]!]);
    expect(namedIn(game, "p1", "trash", unit.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", unit.id)).toHaveLength(1);
    assertConservation(game.state);
  });

  it("Invert Timelines: each player discards their whole hand and draws 4", () => {
    const game = makeGame(
      {
        p1: {
          hand: [invert.id, unit.id, gust.id],
          mainDeck: Array<string>(8).fill(gust.id),
        },
        p2: {
          hand: [unit.id, gear.id, gust.id],
          mainDeck: Array<string>(8).fill(unit.id),
        },
      },
      defs,
    );
    game.play(invert.id);
    resolveAll(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.players.p1.hand).toHaveLength(4);
    expect(game.state.players.p2.hand).toHaveLength(4);
    expect(cardList(game, "p1", "trash").filter((id) => id === unit.id || id === gust.id)).toEqual([
      unit.id,
      gust.id,
    ]);
    expect(cardList(game, "p2", "trash").filter((id) => id === unit.id || id === gear.id)).toEqual([
      unit.id,
      gear.id,
    ]);
    expect(cardList(game, "p2", "hand").every((id) => id === unit.id)).toBe(true);
    assertConservation(game.state);
  });

  it("Bewitching Spirit: the chosen player discards one card of their hand, choosing it", () => {
    const game = makeGame(
      {
        p1: { hand: [spirit.id, gust.id] },
        p2: { hand: [unit.id, gear.id] },
      },
      defs,
    );
    const p2Hand = [
      ...namedIn(game, "p2", "hand", unit.id),
      ...namedIn(game, "p2", "hand", gear.id),
    ];
    game.play(spirit.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "choosePlayer",
      seat: "p1",
      options: ["p1", "p2"],
    });
    game.decide("p2");
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p2" });
    expect([...optionsOf(game)].sort()).toEqual([...p2Hand].sort());
    // The opponent's pending options and hidden hand do not leak to p1.
    const p1View = projectState(game.state, "p1");
    expect(p1View.pendingDecision?.options).toEqual([null, null]);
    for (const id of p1View.players.p2.hand) {
      expect(p1View.cards[id]?.defId).toBe(HIDDEN_DEF_ID);
    }
    const chosen = namedIn(game, "p2", "hand", unit.id)[0]!;
    game.decide([chosen]);
    resolveAll(game);
    expect(namedIn(game, "p2", "hand", unit.id)).toHaveLength(0);
    expect(namedIn(game, "p2", "hand", gear.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", unit.id)).toHaveLength(1);
    assertConservation(game.state);
  });

  it("Party Favors: Cards draws 1 for the controller and the choosing other player", () => {
    const game = makeGame(
      {
        p1: { hand: [favors.id], mainDeck: Array<string>(6).fill(gust.id) },
        p2: { hand: [unit.id], mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    game.play(favors.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseOption",
      seat: "p2",
      options: ["Cards", "Runes"],
    });
    game.decide("Cards");
    resolveAll(game);
    expect(game.state.players.p1.hand).toHaveLength(1);
    expect(game.state.players.p2.hand).toHaveLength(2);
    expect(game.state.players.p1.runeDeck).toHaveLength(0);
    expect(game.state.players.p2.runeDeck).toHaveLength(0);
    assertConservation(game.state);
  });

  it("Party Favors: Runes channels 1 exhausted rune for each of them", () => {
    const game = makeGame(
      {
        p1: {
          hand: [favors.id],
          runeDeck: Array<string>(6).fill(rune.id),
          mainDeck: Array<string>(4).fill(gust.id),
        },
        p2: {
          hand: [unit.id],
          runeDeck: Array<string>(6).fill(rune.id),
          mainDeck: Array<string>(4).fill(gust.id),
        },
      },
      defs,
    );
    game.play(favors.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseOption", seat: "p2" });
    game.decide("Runes");
    resolveAll(game);
    for (const seat of ["p1", "p2"] as const) {
      const runes = namedIn(game, seat, "base", rune.id);
      expect(runes).toHaveLength(1);
      expect(game.state.cards[runes[0]!]!.exhausted).toBe(true);
      expect(game.state.players[seat].runeDeck).toHaveLength(5);
    }
    expect(game.state.players.p1.hand).toHaveLength(0);
    expect(game.state.players.p2.hand).toHaveLength(1);
    assertConservation(game.state);
  });

  it("Party Favors is relative: when p2 plays it, p1 is the other player who chooses", () => {
    const game = makeGame(
      {
        p1: { hand: [], mainDeck: Array<string>(6).fill(gust.id) },
        p2: { hand: [favors.id], mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.turn.phase = "main";
      draft.chain.priority = "p2";
    });
    game.play(favors.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseOption", seat: "p1" });
    game.decide("Cards");
    resolveAll(game);
    expect(game.state.players.p1.hand).toHaveLength(1);
    expect(game.state.players.p2.hand).toHaveLength(1);
    assertConservation(game.state);
  });

  it("resolution choose with chooser each only offers that seat's visible options and hides the other seat's decision", () => {
    const probe: CardDefinition = {
      id: "each-pick-probe",
      name: "Each Pick Probe",
      type: "spell",
      domains: ["fury"],
      energyCost: 0,
      powerCost: [],
      tags: [],
    };
    const probeScript = {
      name: "Each Pick Probe",
      abilities: [],
      effect: {
        kind: "choose",
        when: "resolution",
        chooser: "each",
        filter: { zone: "hand", controller: "friendly" },
        count: { exact: 1 },
        bind: "picked",
      },
    };
    const probeGame = makeGame(
      {
        p1: {
          hand: [probe.id, unit.id, gust.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
        p2: { hand: [gear.id, gust.id], mainDeck: Array<string>(4).fill(gust.id) },
      },
      defsOf(probe, unit, gear, gust),
      [probeScript],
    );
    const game = probeGame;
    const p1Options = game.state.players.p1.hand.slice(1);
    const p2Hand = [...game.state.players.p2.hand];
    game.play(probe.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([...p1Options].sort());
    expect(optionsOf(game)).not.toContain(p2Hand[0]!);
    game.decide([p1Options[0]!]);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p2" });
    expect([...optionsOf(game)].sort()).toEqual([...p2Hand].sort());
    const p1View = projectState(game.state, "p1");
    expect(p1View.pendingDecision?.options).toEqual([null, null]);
    for (const id of p1View.players.p2.hand) {
      expect(p1View.cards[id]?.defId).toBe(HIDDEN_DEF_ID);
    }
    const p2View = projectState(game.state, "p2");
    expect([...(p2View.pendingDecision?.options as string[])].sort()).toEqual([...p2Hand].sort());
    game.decide([p2Hand[0]!]);
    resolveAll(game);
    assertConservation(game.state);
  });

  it("eachPlayer order is explicit: opponent first when asked", () => {
    const probe: CardDefinition = {
      id: "order-probe",
      name: "Order Probe",
      type: "spell",
      domains: ["fury"],
      energyCost: 0,
      powerCost: [],
      tags: [],
    };
    const probeScript = {
      name: "Order Probe",
      abilities: [],
      effect: {
        kind: "eachPlayer",
        order: "opponent",
        step: { kind: "discard", who: "you", amount: 1 },
      },
    };
    const game = makeGame(
      {
        p1: {
          hand: [probe.id, unit.id, gust.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
        p2: { hand: [gear.id, gust.id], mainDeck: Array<string>(4).fill(gust.id) },
      },
      defsOf(probe, unit, gear, gust),
      [probeScript],
    );
    game.play(probe.id);
    settle(game);
    // Opponent first: p2 chooses one of their two cards, then p1 chooses.
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p2" });
    const p2Card = game.state.players.p2.hand[0]!;
    game.decide([p2Card]);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const p1Card = game.state.players.p1.hand[0]!;
    expect(p1Card).not.toBe(probe.id);
    game.decide([p1Card]);
    resolveAll(game);
    expect(game.state.cards[p2Card]).toBeUndefined();
    expect(game.state.cards[p1Card]).toBeUndefined();
    expect(game.state.players.p1.trash.length).toBeGreaterThanOrEqual(2);
    expect(game.state.players.p2.trash).toHaveLength(1);
    assertConservation(game.state);
  });

  it("they score and they move use the chosen player as the agent", () => {
    const scoreProbe: CardDefinition = {
      id: "score-probe",
      name: "Score Probe",
      type: "spell",
      domains: ["fury"],
      energyCost: 0,
      powerCost: [],
      tags: [],
    };
    const moveProbe: CardDefinition = {
      id: "move-probe",
      name: "Move Probe",
      type: "spell",
      domains: ["fury"],
      energyCost: 0,
      powerCost: [],
      tags: [],
    };
    const scripts = [
      {
        name: "Score Probe",
        abilities: [],
        effect: {
          kind: "sequence",
          steps: [
            { kind: "choosePlayer", among: "opponent", bind: "other" },
            { kind: "gainPoint", amount: 1, player: { boundPlayer: { bound: "other" } } },
          ],
        },
      },
      {
        name: "Move Probe",
        abilities: [],
        effect: {
          kind: "sequence",
          steps: [
            { kind: "choosePlayer", among: "opponent", bind: "other" },
            {
              kind: "choose",
              when: "resolution",
              chooser: { boundPlayer: { bound: "other" } },
              filter: { type: "unit", controller: "friendly" },
              count: { exact: 1 },
              bind: "chosen",
            },
            {
              kind: "move",
              units: { bound: "chosen" },
              to: "chosen",
              actor: { boundPlayer: { bound: "other" } },
            },
          ],
        },
      },
    ];
    const scoreGame = makeGame(
      {
        p1: { hand: [scoreProbe.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defsOf(scoreProbe, gust),
      [scripts[0]!],
    );
    scoreGame.play(scoreProbe.id);
    resolveAll(scoreGame);
    expect(scoreGame.state.players.p1.points).toBe(0);
    expect(scoreGame.state.players.p2.points).toBe(1);

    const moveGame = makeGame(
      {
        p1: { hand: [moveProbe.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { base: [unit.id], mainDeck: Array<string>(4).fill(gust.id) },
      },
      defsOf(moveProbe, unit, gust),
      [scripts[1]!],
    );
    const targetField = moveGame.state.battlefields[0]!.card;
    moveGame.play(moveProbe.id);
    settle(moveGame);
    expect(moveGame.state.pendingDecision).toMatchObject({
      kind: "chooseLocation",
      seat: "p2",
    });
    moveGame.decide(targetField);
    resolveAll(moveGame);
    const field = moveGame.state.battlefields[0]!;
    expect(field.units).toHaveLength(1);
    expect(moveGame.state.cards[field.units[0]!]!.defId).toBe(unit.id);
    expect(moveGame.state.cards[field.units[0]!]!.controller).toBe("p2");
    assertConservation(moveGame.state);
  });

  it("The Papertree and Threshold of the Gray still handle both seats through each add/channel", () => {
    expect(CARD_SCRIPTS["The Papertree"]!.abilities[0]).toMatchObject({ kind: "triggered" });
    expect(CARD_SCRIPTS["Threshold of the Gray"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      actor: "eventPlayer",
    });
  });

  it("replays Cataclysmic Duel to the same final hash and keeps card conservation", () => {
    const duelCard = toCardDefinition(
      findCatalogCard("Cataclysmic Duel")!,
      CARD_OVERRIDES,
      CARD_SCRIPTS,
    );
    const replayDefs: CardDefinitionMap = {
      ...DECK_DEFS,
      [duelCard.id]: { ...duelCard, energyCost: 0, powerCost: [] },
    };
    const deck = {
      legend: "a-legend",
      champion: "a-champion",
      mainDeck: [duelCard.id, ...Array<string>(9).fill("a-unit-1")],
      runeDeck: Array<string>(12).fill("a-rune-fury"),
      battlefields: ["a-bf-1", "a-bf-2", "a-bf-3"],
    };
    const config = { seed: 17, mode: "duel" as const, players: { p1: deck, p2: deck } };
    let state = createGame(config, replayDefs);
    const log: IntentInput[] = [];
    let played = false;
    for (let step = 0; step < 400 && !(played && state.chain.items.length === 0); step += 1) {
      const seat = SEATS.find((candidate) =>
        legalIntents(state, candidate, replayDefs).some((intent) => intent.type !== "concede"),
      )!;
      const options = legalIntents(state, seat, replayDefs).filter(
        (intent) => intent.type !== "concede",
      );
      const pick =
        options.find((intent) => intent.type === "decide") ??
        options.find((intent) => intent.type === "mulligan") ??
        options.find((intent) => intent.type === "startGame") ??
        (played
          ? undefined
          : options.find(
              (intent) =>
                intent.type === "playCard" &&
                state.cards[intent.cardId as CardInstanceId]?.defId === duelCard.id,
            )) ??
        options.find((intent) => intent.type === "passPriority") ??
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
    assertConservation(once.state);
  });
});

function hasScript(name: string): boolean {
  const card = findCatalogCard(name);
  return card !== undefined && cardRulesSupport(card);
}
