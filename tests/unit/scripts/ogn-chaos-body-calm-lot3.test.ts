import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import {
  DEFAULT_RULES,
  HIDDEN_DEF_ID,
  IllegalIntentError,
  getMight,
  hashState,
  keywordsOf,
  legalIntents,
  projectState,
  type CardDefinition,
  type CardInstanceId,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { BASIC_RUNE_SCRIPTS, CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { ANIVIA_PRIMAL } from "@/lib/sim/scripts/cards/anivia-primal";
import { ARENA_BAR } from "@/lib/sim/scripts/cards/arena-bar";
import { CATALYST_OF_AEONS } from "@/lib/sim/scripts/cards/catalyst-of-aeons";
import { CITHRIA_OF_CLOUDFIELD } from "@/lib/sim/scripts/cards/cithria-of-cloudfield";
import { FLURRY_OF_BLADES } from "@/lib/sim/scripts/cards/flurry-of-blades";
import { KINKOU_MONK } from "@/lib/sim/scripts/cards/kinkou-monk";
import { MISS_FORTUNE_BOUNTY_HUNTER } from "@/lib/sim/scripts/cards/miss-fortune-bounty-hunter";
import { MOBILIZE } from "@/lib/sim/scripts/cards/mobilize";
import { PAKAA_CUB } from "@/lib/sim/scripts/cards/pakaa-cub";
import { PIT_ROOKIE } from "@/lib/sim/scripts/cards/pit-rookie";
import { PRIMAL_STRENGTH } from "@/lib/sim/scripts/cards/primal-strength";
import { QIYANA_VICTORIOUS } from "@/lib/sim/scripts/cards/qiyana-victorious";
import { SEAL_OF_STRENGTH } from "@/lib/sim/scripts/cards/seal-of-strength";
import { STORMCLAW_URSINE } from "@/lib/sim/scripts/cards/stormclaw-ursine";
import { YASUO_UNFORGIVEN } from "@/lib/sim/scripts/cards/yasuo-unforgiven";
import { scenario } from "./harness";

/** Lote OGN/chaos+body+calm 3 (#313): as 15 cartas expressáveis na DSL atual. */
const LOT = [
  MISS_FORTUNE_BOUNTY_HUNTER,
  YASUO_UNFORGIVEN,
  ANIVIA_PRIMAL,
  ARENA_BAR,
  CATALYST_OF_AEONS,
  CITHRIA_OF_CLOUDFIELD,
  FLURRY_OF_BLADES,
  KINKOU_MONK,
  MOBILIZE,
  PAKAA_CUB,
  PIT_ROOKIE,
  PRIMAL_STRENGTH,
  QIYANA_VICTORIOUS,
  SEAL_OF_STRENGTH,
  STORMCLAW_URSINE,
];
const NAMES = LOT.map(({ name }) => name);
const EXCLUDED = [
  "Deadbloom Predator",
  "Mistfall",
  "Pirate's Haven",
  "Sett - Brawler",
  "Spoils of War",
  "Volibear - Imposing",
  "Warwick - Hunter",
  "Wildclaw Shaman",
];
const scripts = [...BASIC_RUNE_SCRIPTS, ...LOT];

const def = (name: string): CardDefinition =>
  toCardDefinition(findCatalogCard(name)!, CARD_OVERRIDES, {});
const free = (name: string): CardDefinition => ({ ...def(name), energyCost: 0, powerCost: [] });

const missFortune = def("Miss Fortune - Bounty Hunter");
const yasuo = def("Yasuo - Unforgiven");
const anivia = free("Anivia - Primal");
const arenaBar = free("Arena Bar");
const catalyst = free("Catalyst of Aeons");
const cithria = free("Cithria of Cloudfield");
const flurry = free("Flurry of Blades");
const kinkou = free("Kinkou Monk");
const mobilize = free("Mobilize");
const pakaa = free("Pakaa Cub");
const pitRookie = free("Pit Rookie");
const primal = free("Primal Strength");
const qiyana = free("Qiyana - Victorious");
const sealStrength = def("Seal of Strength");
const stormclaw = free("Stormclaw Ursine");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const bodyRune = def("Body Rune");
const defs = Object.fromEntries(
  [
    missFortune,
    yasuo,
    anivia,
    arenaBar,
    catalyst,
    cithria,
    flurry,
    kinkou,
    mobilize,
    pakaa,
    pitRookie,
    primal,
    qiyana,
    sealStrength,
    stormclaw,
    sergeant,
    gust,
    bodyRune,
  ].map((card) => [card.id, card]),
);

type Game = ReturnType<typeof scenario>;
const providers = DEFAULT_RULES.effectProviders;

const idsOf = (game: Game, seat: Seat, zone: "hand" | "base" | "trash" | "mainDeck") =>
  game.state.players[seat][zone];
const named = (game: Game, seat: Seat, zone: "hand" | "base" | "trash", defId: string) =>
  idsOf(game, seat, zone).filter((id) => game.state.cards[id]!.defId === defId);
const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);
const damageOf = (game: Game, id: CardInstanceId) => game.state.cards[id]!.damage;
const keywords = (game: Game, id: CardInstanceId) =>
  keywordsOf(game.state, game.defs, id, providers);
const bf = (game: Game, index: 0 | 1) => game.state.battlefields[index]!;

function rejectionOf(run: () => unknown): IllegalIntentError {
  try {
    run();
  } catch (error) {
    if (error instanceof IllegalIntentError) return error;
    throw error;
  }
  throw new Error("The intent was accepted");
}

function optionsOf(game: Game): readonly CardInstanceId[] {
  return game.state.pendingDecision!.options as readonly CardInstanceId[];
}

/** Passes Priority until the Chain is empty, failing on a pending decision. */
function resolveAll(game: Game) {
  for (let guard = 0; guard < 20 && game.state.chain.items.length > 0; guard++) {
    expect(game.state.pendingDecision).toBeNull();
    game.passBoth();
  }
  expect(game.state.chain.items).toHaveLength(0);
}

/** Answers pending mode/object decisions until the chain settles. */
function finish(game: Game, modeIndex = 0) {
  for (let guard = 0; guard < 30; guard++) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "chooseMode") game.decide([String(modeIndex)]);
      else if (decision.kind === "chooseObjects") game.decide(optionsOf(game));
      else throw new Error(`Unexpected decision ${decision.kind}`);
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    break;
  }
  expect(game.state.pendingDecision).toBeNull();
  expect(game.state.chain.items).toHaveLength(0);
}

function placeAt(game: Game, index: 0 | 1, seat: Seat, ids: readonly CardInstanceId[]) {
  game.edit((draft) => {
    for (const side of ["p1", "p2"] as const) {
      draft.players[side].base = draft.players[side].base.filter((id) => !ids.includes(id));
    }
    draft.battlefields[index]!.units.push(...ids);
    draft.battlefields[index]!.controller = seat;
  });
}

describe("OGN/chaos+body+calm lot 3 (#313): registry and rules support", () => {
  it("every script passes buildScriptMap and is registered by name", () => {
    expect(Object.keys(buildScriptMap(LOT)).sort()).toEqual([...NAMES].sort());
    for (const name of NAMES) expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
  });

  it("rules-support marks every card of the lot Trainer-ready", () => {
    for (const name of NAMES) {
      const card = findCatalogCard(name)!;
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(card), name).toBe(true);
    }
  });

  it("registers the cards unlocked by the engine gaps of #358", () => {
    for (const name of EXCLUDED) {
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });
});

describe("Miss Fortune - Bounty Hunter: :rb_exhaust:: Give a unit [Ganking] this turn.", () => {
  it("gives any chosen unit Ganking this turn and exhausts the legend", () => {
    const game = scenario(
      {
        p1: { legend: missFortune.id, base: [sergeant.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
      scripts,
    );
    const legend = game.state.players.p1.legendZone[0]!;
    const [mine] = named(game, "p1", "base", sergeant.id);
    const [theirs] = named(game, "p2", "base", sergeant.id);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: legend,
      abilityId: "giveGanking",
    });
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([mine!, theirs!].sort());
    game.decide([theirs!]);
    resolveAll(game);
    expect(game.state.cards[legend]!.exhausted).toBe(true);
    expect(keywords(game, theirs!).some((keyword) => keyword.id === "ganking")).toBe(true);
    expect(keywords(game, mine!).some((keyword) => keyword.id === "ganking")).toBe(false);

    game.apply({ type: "endTurn", seat: "p1" });
    expect(keywords(game, theirs!).some((keyword) => keyword.id === "ganking")).toBe(false);
  });

  it("rejects an exhausted legend and a board with no unit to target", () => {
    const exhausted = scenario(
      { p1: { legend: missFortune.id, base: [sergeant.id] } },
      defs,
      scripts,
    );
    const legend = exhausted.state.players.p1.legendZone[0]!;
    exhausted.edit((draft) => {
      draft.cards[legend]!.exhausted = true;
    });
    expect(
      rejectionOf(() =>
        exhausted.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: legend,
          abilityId: "giveGanking",
        }),
      ).code,
    ).toBe("card_exhausted");

    const empty = scenario({ p1: { legend: missFortune.id } }, defs, scripts);
    expect(
      rejectionOf(() =>
        empty.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: empty.state.players.p1.legendZone[0]!,
          abilityId: "giveGanking",
        }),
      ).code,
    ).toBe("no_legal_targets");
  });
});

describe("Yasuo - Unforgiven: :rb_energy_2:, :rb_exhaust:: Move a friendly unit to or from its base.", () => {
  it("moves a friendly unit at a battlefield to its base for :rb_energy_2: and exhaust", () => {
    const game = scenario({ p1: { legend: yasuo.id, base: [sergeant.id] } }, defs, scripts);
    const legend = game.state.players.p1.legendZone[0]!;
    const [unit] = named(game, "p1", "base", sergeant.id);
    placeAt(game, 0, "p1", [unit!]);
    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: legend,
      abilityId: "moveToOrFromBase",
    });
    // #598: only the viable mode is offered, so it is taken at once.
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(bf(game, 0).units).toEqual([]);
    expect(named(game, "p1", "base", sergeant.id)).toEqual([unit!]);
    expect(game.state.cards[legend]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("moves a friendly unit from its base to a chosen battlefield", () => {
    const game = scenario({ p1: { legend: yasuo.id, base: [sergeant.id] } }, defs, scripts);
    const legend = game.state.players.p1.legendZone[0]!;
    const [unit] = named(game, "p1", "base", sergeant.id);
    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: legend,
      abilityId: "moveToOrFromBase",
    });
    // #598: with the unit in the Base only the second mode is viable, taken at once.
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([bf(game, 0).card, bf(game, 1).card].sort());
    game.decide([bf(game, 1).card]);
    resolveAll(game);
    expect(bf(game, 1).units).toEqual([unit!]);
    expect(named(game, "p1", "base", sergeant.id)).toHaveLength(0);
  });

  it("rejects a mode with no legal friendly unit and the cost without Energy", () => {
    const noUnit = scenario({ p1: { legend: yasuo.id } }, defs, scripts);
    const legend = noUnit.state.players.p1.legendZone[0]!;
    noUnit.edit((draft) => {
      draft.runePools.p1.energy = 2;
    });
    expect(
      rejectionOf(() => {
        noUnit.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: legend,
          abilityId: "moveToOrFromBase",
        });
      }).code,
    ).toBe("no_legal_targets");

    const inBase = scenario({ p1: { legend: yasuo.id, base: [sergeant.id] } }, defs, scripts);
    const inBaseLegend = inBase.state.players.p1.legendZone[0]!;
    inBase.edit((draft) => {
      draft.runePools.p1.energy = 2;
    });
    inBase.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: inBaseLegend,
      abilityId: "moveToOrFromBase",
    });
    // The battlefield-to-Base mode has no unit: only the other mode is offered.
    expect(inBase.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect(rejectionOf(() => inBase.decide(["0"])).code).toBe("invalid_intent");

    const poor = scenario({ p1: { legend: yasuo.id, base: [sergeant.id] } }, defs, scripts);
    expect(
      rejectionOf(() =>
        poor.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: poor.state.players.p1.legendZone[0]!,
          abilityId: "moveToOrFromBase",
        }),
      ).code,
    ).toBe("cannot_pay_cost");
  });
});

describe("Anivia - Primal: When I attack, deal 3 to all enemy units here.", () => {
  it("deals 3 to all enemy units at its battlefield, not to the base", () => {
    const game = scenario(
      { p1: { base: [anivia.id] }, p2: { base: [sergeant.id, sergeant.id, sergeant.id] } },
      defs,
      scripts,
    );
    const [attacker] = named(game, "p1", "base", anivia.id);
    const [enemyA, enemyB, away] = named(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemyA!, enemyB!]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [attacker!],
      destination: { kind: "battlefield", id: bf(game, 0).card },
    });
    resolveAll(game);
    expect(damageOf(game, enemyA!)).toBe(3);
    expect(damageOf(game, enemyB!)).toBe(3);
    expect(damageOf(game, away!)).toBe(0);
    expect(damageOf(game, attacker!)).toBe(0);
  });
});

describe("Arena Bar: :rb_exhaust:: Buff an exhausted friendly unit.", () => {
  it("buffs only the chosen exhausted friendly unit and exhausts itself", () => {
    const game = scenario(
      {
        p1: { base: [arenaBar.id, sergeant.id, sergeant.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
      scripts,
    );
    const [gear] = named(game, "p1", "base", arenaBar.id);
    const [exhausted, ready] = named(game, "p1", "base", sergeant.id);
    const [enemy] = named(game, "p2", "base", sergeant.id);
    game.edit((draft) => {
      draft.cards[exhausted!]!.exhausted = true;
      draft.cards[enemy!]!.exhausted = true;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "buffExhausted",
    });
    resolveAll(game);
    expect(mightOf(game, exhausted!)).toBe(5);
    expect(mightOf(game, ready!)).toBe(4);
    expect(mightOf(game, enemy!)).toBe(4);
    expect(game.state.cards[gear!]!.exhausted).toBe(true);
  });

  it("rejects when no friendly unit is exhausted", () => {
    const game = scenario({ p1: { base: [arenaBar.id, sergeant.id] } }, defs, scripts);
    const [gear] = named(game, "p1", "base", arenaBar.id);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: gear!,
          abilityId: "buffExhausted",
        }),
      ).code,
    ).toBe("no_legal_targets");
  });
});

describe("Catalyst of Aeons: Channel 2 runes exhausted. If you couldn't channel 2 runes this way, draw 1.", () => {
  it("channels 2 exhausted runes and does not draw", () => {
    const game = scenario(
      {
        p1: {
          hand: [catalyst.id],
          mainDeck: [gust.id, gust.id],
          runeDeck: [bodyRune.id, bodyRune.id],
        },
      },
      defs,
      scripts,
    );
    game.play(catalyst.id);
    resolveAll(game);
    const runes = named(game, "p1", "base", bodyRune.id);
    expect(runes).toHaveLength(2);
    expect(runes.every((id) => game.state.cards[id]!.exhausted)).toBe(true);
    expect(named(game, "p1", "hand", gust.id)).toHaveLength(0);
  });

  it("draws 1 when it channels only 1 or 0 runes", () => {
    for (const available of [1, 0]) {
      const game = scenario(
        {
          p1: {
            hand: [catalyst.id],
            mainDeck: [gust.id],
            runeDeck: Array<string>(available).fill(bodyRune.id),
          },
        },
        defs,
        scripts,
      );
      game.play(catalyst.id);
      resolveAll(game);
      expect(named(game, "p1", "base", bodyRune.id), `runes ${available}`).toHaveLength(available);
      expect(named(game, "p1", "hand", gust.id), `draw ${available}`).toHaveLength(1);
    }
  });
});

describe("Cithria of Cloudfield: When you play another unit, buff me.", () => {
  it("buffs itself when you play another unit, not when it is played or when the opponent plays one", () => {
    const game = scenario(
      {
        p1: { hand: [cithria.id, sergeant.id], base: [sergeant.id] },
        p2: { hand: [sergeant.id] },
      },
      defs,
      scripts,
    );
    const [existing] = named(game, "p1", "base", sergeant.id);
    game.play(cithria.id);
    resolveAll(game);
    const [played] = named(game, "p1", "base", cithria.id);
    expect(mightOf(game, played!)).toBe(1);

    game.play(sergeant.id);
    resolveAll(game);
    expect(mightOf(game, played!)).toBe(2);
    expect(mightOf(game, existing!)).toBe(4);

    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    game.play(sergeant.id, { seat: "p2" });
    resolveAll(game);
    expect(mightOf(game, played!)).toBe(2);
  });
});

describe("Flurry of Blades: [Reaction]. Deal 1 to all units at battlefields.", () => {
  it("deals 1 to every unit at battlefields, both sides, never to units in a base", () => {
    const game = scenario(
      {
        p1: { hand: [flurry.id], base: [sergeant.id, sergeant.id] },
        p2: { base: [sergeant.id, sergeant.id, sergeant.id] },
      },
      defs,
      scripts,
    );
    const [myField, myBase] = named(game, "p1", "base", sergeant.id);
    const [theirField, theirFieldTwo, theirBase] = named(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p1", [myField!]);
    placeAt(game, 0, "p2", [theirField!]);
    placeAt(game, 1, "p2", [theirFieldTwo!]);
    game.play(flurry.id);
    resolveAll(game);
    for (const id of [myField!, theirField!, theirFieldTwo!]) expect(damageOf(game, id)).toBe(1);
    for (const id of [myBase!, theirBase!]) expect(damageOf(game, id)).toBe(0);
  });

  it("is a [Reaction]: can be played on the opponent's turn", () => {
    const game = scenario({ p1: { hand: [flurry.id] } }, defs, scripts);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p1";
    });
    game.play(flurry.id, { seat: "p1" });
    resolveAll(game);
    expect(named(game, "p1", "trash", flurry.id)).toHaveLength(1);
  });
});

describe("Kinkou Monk: When you play me, buff up to two other friendly units.", () => {
  it("offers only other friendly units, buffs the chosen ones, and allows zero", () => {
    const game = scenario(
      {
        p1: { hand: [kinkou.id], base: [sergeant.id, sergeant.id, sergeant.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
      scripts,
    );
    const mine = named(game, "p1", "base", sergeant.id);
    const [enemy] = named(game, "p2", "base", sergeant.id);
    game.play(kinkou.id);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      seat: "p1",
      params: { min: 0, max: 2 },
    });
    expect([...optionsOf(game)].sort()).toEqual([...mine].sort());
    expect(optionsOf(game)).not.toContain(enemy);
    game.decide([mine[0]!]);
    resolveAll(game);
    const [monk] = named(game, "p1", "base", kinkou.id);
    expect(mightOf(game, mine[0]!)).toBe(5);
    expect(mightOf(game, mine[1]!)).toBe(4);
    expect(mightOf(game, mine[2]!)).toBe(4);
    expect(mightOf(game, monk!)).toBe(4);
    expect(mightOf(game, enemy!)).toBe(4);
  });

  it("does nothing and asks nothing with no other friendly unit", () => {
    const game = scenario({ p1: { hand: [kinkou.id] } }, defs, scripts);
    game.play(kinkou.id);
    resolveAll(game);
    const [monk] = named(game, "p1", "base", kinkou.id);
    expect(mightOf(game, monk!)).toBe(4);
  });
});

describe("Mobilize: Channel 1 rune exhausted. If you can't, draw 1.", () => {
  it("channels 1 exhausted rune without drawing", () => {
    const game = scenario(
      { p1: { hand: [mobilize.id], mainDeck: [gust.id], runeDeck: [bodyRune.id] } },
      defs,
      scripts,
    );
    game.play(mobilize.id);
    resolveAll(game);
    const [rune] = named(game, "p1", "base", bodyRune.id);
    expect(rune).toBeDefined();
    expect(game.state.cards[rune!]!.exhausted).toBe(true);
    expect(named(game, "p1", "hand", gust.id)).toHaveLength(0);
  });

  it("draws 1 when the Rune Deck is empty", () => {
    const game = scenario(
      { p1: { hand: [mobilize.id], mainDeck: [gust.id], runeDeck: [] } },
      defs,
      scripts,
    );
    game.play(mobilize.id);
    resolveAll(game);
    expect(named(game, "p1", "hand", gust.id)).toHaveLength(1);
  });
});

describe("Pakaa Cub: [Hidden].", () => {
  it("has Hidden and can be hidden facedown at a controlled battlefield", () => {
    const game = scenario({ p1: { hand: [pakaa.id] } }, defs, scripts);
    const [card] = named(game, "p1", "hand", pakaa.id);
    expect(keywords(game, card!)).toEqual([{ id: "hidden" }]);
    const field = bf(game, 0).card;
    game.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
      draft.runePools.p1.universal = 1;
    });
    const intent: IntentInput = {
      type: "hide",
      seat: "p1",
      cardId: card!,
      battlefieldId: field,
    };
    expect(legalIntents(game.state, "p1", game.defs)).toContainEqual(intent);
    game.apply(intent);
    const hidden = bf(game, 0).facedown!;
    expect(game.state.cards[hidden]!.defId).toBe(pakaa.id);
    expect(game.state.runePools.p1.universal).toBe(0);
    const view = projectState(game.state, "p2");
    expect(view.cards[view.battlefields[0]!.facedown!]!.defId).toBe(HIDDEN_DEF_ID);
  });
});

describe("Pit Rookie: When you play me, buff another friendly unit.", () => {
  it("asks for another friendly unit and buffs only it", () => {
    const game = scenario(
      {
        p1: { hand: [pitRookie.id], base: [sergeant.id, sergeant.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
      scripts,
    );
    const [mine, other] = named(game, "p1", "base", sergeant.id);
    const [enemy] = named(game, "p2", "base", sergeant.id);
    game.play(pitRookie.id);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      seat: "p1",
      params: { min: 1, max: 1 },
    });
    expect([...optionsOf(game)].sort()).toEqual([mine!, other!].sort());
    expect(optionsOf(game)).not.toContain(enemy);
    game.decide([mine!]);
    resolveAll(game);
    const [rookie] = named(game, "p1", "base", pitRookie.id);
    expect(mightOf(game, mine!)).toBe(5);
    expect(mightOf(game, other!)).toBe(4);
    expect(mightOf(game, rookie!)).toBe(2);
    expect(mightOf(game, enemy!)).toBe(4);
  });

  it("does nothing when there is no other friendly unit", () => {
    const game = scenario(
      { p1: { hand: [pitRookie.id] }, p2: { base: [sergeant.id] } },
      defs,
      scripts,
    );
    game.play(pitRookie.id);
    resolveAll(game);
    const [rookie] = named(game, "p1", "base", pitRookie.id);
    expect(mightOf(game, rookie!)).toBe(2);
  });
});

describe("Primal Strength: [Action]. Give a unit +7 :rb_might: this turn.", () => {
  it("gives a chosen unit +7 Might this turn, expiring at the end of the turn", () => {
    const game = scenario(
      {
        p1: { hand: [primal.id], base: [sergeant.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
      scripts,
    );
    const [mine] = named(game, "p1", "base", sergeant.id);
    const [theirs] = named(game, "p2", "base", sergeant.id);
    game.play(primal.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([mine!, theirs!].sort());
    game.decide([theirs!]);
    resolveAll(game);
    expect(mightOf(game, theirs!)).toBe(11);
    expect(mightOf(game, mine!)).toBe(4);
    game.apply({ type: "endTurn", seat: "p1" });
    expect(mightOf(game, theirs!)).toBe(4);
  });

  it("rejects a play with no unit to target and on the opponent's turn", () => {
    const noTarget = scenario({ p1: { hand: [primal.id] } }, defs, scripts);
    expect(rejectionOf(() => noTarget.play(primal.id)).code).toBe("no_legal_targets");

    const wrongTurn = scenario({ p1: { hand: [primal.id], base: [sergeant.id] } }, defs, scripts);
    wrongTurn.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p1";
    });
    expect(rejectionOf(() => wrongTurn.play(primal.id, { seat: "p1" })).code).toBe(
      "invalid_timing",
    );
  });
});

describe("Qiyana - Victorious: [Deflect]. When I conquer, draw 1 or channel 1 rune exhausted.", () => {
  function conquer(modeIndex: number) {
    const game = scenario(
      {
        p1: {
          base: [qiyana.id],
          mainDeck: [gust.id],
          runeDeck: [bodyRune.id],
        },
        p2: { mainDeck: [gust.id] },
      },
      defs,
      scripts,
    );
    const [unit] = named(game, "p1", "base", qiyana.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit!],
      destination: { kind: "battlefield", id: bf(game, 0).card },
    });
    game.apply({ type: "passFocus", seat: "p1" });
    game.apply({ type: "passFocus", seat: "p2" });
    finish(game, modeIndex);
    expect(bf(game, 0).controller).toBe("p1");
    return game;
  }

  it("has Deflect 1", () => {
    const game = scenario({ p1: { base: [qiyana.id] } }, defs, scripts);
    const [unit] = named(game, "p1", "base", qiyana.id);
    expect(keywords(game, unit!)).toEqual([{ id: "deflect", value: 1 }]);
  });

  it("draws 1 when the draw mode is chosen", () => {
    const game = conquer(0);
    expect(named(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(named(game, "p1", "base", bodyRune.id)).toHaveLength(0);
  });

  it("channels 1 rune exhausted when the channel mode is chosen", () => {
    const game = conquer(1);
    const [rune] = named(game, "p1", "base", bodyRune.id);
    expect(rune).toBeDefined();
    expect(game.state.cards[rune!]!.exhausted).toBe(true);
    expect(named(game, "p1", "hand", gust.id)).toHaveLength(0);
  });
});

describe("Seal of Strength: :rb_exhaust:: [Reaction] — [Add] :rb_rune_body:.", () => {
  it("adds 1 Body Power and exhausts itself", () => {
    const game = scenario({ p1: { base: [sealStrength.id] } }, defs, scripts);
    const [gear] = named(game, "p1", "base", sealStrength.id);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "addBody",
    });
    expect(game.state.runePools.p1.power.body).toBe(1);
    expect(game.state.cards[gear!]!.exhausted).toBe(true);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: gear!,
          abilityId: "addBody",
        }),
      ).code,
    ).toBe("card_exhausted");
  });

  it("is a [Reaction]: works on the opponent's turn", () => {
    const game = scenario({ p1: { base: [sealStrength.id] } }, defs, scripts);
    const [gear] = named(game, "p1", "base", sealStrength.id);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "addBody",
    });
    expect(game.state.runePools.p1.power.body).toBe(1);
  });
});

describe("Stormclaw Ursine: [Tank]. When you play me, channel 1 rune exhausted.", () => {
  it("has Tank and channels 1 exhausted rune when played", () => {
    const game = scenario({ p1: { hand: [stormclaw.id], runeDeck: [bodyRune.id] } }, defs, scripts);
    game.play(stormclaw.id);
    resolveAll(game);
    const [unit] = named(game, "p1", "base", stormclaw.id);
    expect(keywords(game, unit!)).toEqual([{ id: "tank" }]);
    const [rune] = named(game, "p1", "base", bodyRune.id);
    expect(rune).toBeDefined();
    expect(game.state.cards[rune!]!.exhausted).toBe(true);
  });

  it("does nothing extra when the Rune Deck is empty", () => {
    const game = scenario({ p1: { hand: [stormclaw.id], runeDeck: [] } }, defs, scripts);
    game.play(stormclaw.id);
    resolveAll(game);
    expect(named(game, "p1", "base", stormclaw.id)).toHaveLength(1);
  });
});

describe("replay and hidden information", () => {
  it("a lot scenario replays to the same state", () => {
    const run = () => {
      const game = scenario(
        {
          p1: {
            legend: missFortune.id,
            hand: [catalyst.id, primal.id],
            base: [sergeant.id],
            runeDeck: [bodyRune.id, bodyRune.id],
            mainDeck: [gust.id],
          },
          p2: { base: [sergeant.id] },
        },
        defs,
        scripts,
      );
      game.play(catalyst.id);
      resolveAll(game);
      game.play(primal.id);
      if (game.state.pendingDecision) game.decide(optionsOf(game).slice(0, 1));
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });

  it("the opponent's projection hides cards in the other player's hand", () => {
    const game = scenario({ p1: { hand: [catalyst.id, primal.id] } }, defs, scripts);
    const view = projectState(game.state, "p2");
    expect(view.players.p1.hand).toHaveLength(2);
    for (const id of view.players.p1.hand) {
      expect(view.cards[id]!.defId).not.toBe(catalyst.id);
      expect(view.cards[id]!.defId).not.toBe(primal.id);
    }
  });
});
