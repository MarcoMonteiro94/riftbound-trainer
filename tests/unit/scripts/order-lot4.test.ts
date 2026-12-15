import { describe, expect, it } from "vitest";
import { findCatalogCard, hasRulesScript, cardRulesSupport } from "@/lib/sim/cards";
import { TOKEN_DEFINITIONS } from "@/lib/sim/cards/tokens";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import {
  DEFAULT_RULES,
  IllegalIntentError,
  getMight,
  hashState,
  keywordsOf,
  projectState,
  type CardDefinition,
  type CardInstanceId,
  type GameState,
  type Seat,
} from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { BASIC_RUNE_SCRIPTS, CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { DARIUS_EXECUTIONER } from "@/lib/sim/scripts/cards/darius-executioner";
import { FACEBREAKER } from "@/lib/sim/scripts/cards/facebreaker";
import { FIORA_VICTORIOUS } from "@/lib/sim/scripts/cards/fiora-victorious";
import { FORGE_OF_THE_FUTURE } from "@/lib/sim/scripts/cards/forge-of-the-future";
import { GRAND_STRATEGEM } from "@/lib/sim/scripts/cards/grand-strategem";
import { GUST } from "@/lib/sim/scripts/cards/gust";
import { HARNESSED_DRAGON } from "@/lib/sim/scripts/cards/harnessed-dragon";
import { HIDDEN_BLADE } from "@/lib/sim/scripts/cards/hidden-blade";
import { KARMA_CHANNELER } from "@/lib/sim/scripts/cards/karma-channeler";
import { LEE_SIN_BLIND_MONK } from "@/lib/sim/scripts/cards/lee-sin-blind-monk";
import { LEONA_DETERMINED } from "@/lib/sim/scripts/cards/leona-determined";
import { MACHINE_EVANGEL } from "@/lib/sim/scripts/cards/machine-evangel";
import { PEAK_GUARDIAN } from "@/lib/sim/scripts/cards/peak-guardian";
import { SALVAGE } from "@/lib/sim/scripts/cards/salvage";
import { SEAL_OF_UNITY } from "@/lib/sim/scripts/cards/seal-of-unity";
import { SHEN_KINKOU } from "@/lib/sim/scripts/cards/shen-kinkou";
import { SHOWSTOPPER } from "@/lib/sim/scripts/cards/showstopper";
import { SOARING_SCOUT } from "@/lib/sim/scripts/cards/soaring-scout";
import { TRIFARIAN_GLORYSEEKER } from "@/lib/sim/scripts/cards/trifarian-gloryseeker";
import { VANGUARD_CAPTAIN } from "@/lib/sim/scripts/cards/vanguard-captain";
import { VENGEANCE } from "@/lib/sim/scripts/cards/vengeance";
import { VIKTOR_LEADER } from "@/lib/sim/scripts/cards/viktor-leader";
import { scenario } from "./harness";

/** Lote OGN/order lote 4 (#314): as 21 cartas expressáveis na DSL atual. */
const LOT = [
  SHOWSTOPPER,
  LEE_SIN_BLIND_MONK,
  DARIUS_EXECUTIONER,
  FACEBREAKER,
  FIORA_VICTORIOUS,
  FORGE_OF_THE_FUTURE,
  GRAND_STRATEGEM,
  HARNESSED_DRAGON,
  HIDDEN_BLADE,
  KARMA_CHANNELER,
  LEONA_DETERMINED,
  MACHINE_EVANGEL,
  PEAK_GUARDIAN,
  SALVAGE,
  SEAL_OF_UNITY,
  SHEN_KINKOU,
  SOARING_SCOUT,
  TRIFARIAN_GLORYSEEKER,
  VANGUARD_CAPTAIN,
  VENGEANCE,
  VIKTOR_LEADER,
];
const NAMES = LOT.map(({ name }) => name);
const scripts = [...BASIC_RUNE_SCRIPTS, ...LOT, GUST];

const def = (name: string): CardDefinition =>
  toCardDefinition(findCatalogCard(name)!, CARD_OVERRIDES, {});
const free = (name: string): CardDefinition => ({ ...def(name), energyCost: 0, powerCost: [] });

const showstopper = free("Showstopper");
const leeSin = def("Lee Sin - Blind Monk");
const darius = free("Darius - Executioner");
const facebreaker = free("Facebreaker");
const fiora = free("Fiora - Victorious");
const forge = free("Forge of the Future");
const grand = free("Grand Strategem");
const dragon = free("Harnessed Dragon");
const hiddenBlade = free("Hidden Blade");
const karma = free("Karma - Channeler");
const leona = free("Leona - Determined");
const evangel = free("Machine Evangel");
const peak = free("Peak Guardian");
const salvage = free("Salvage");
const sealUnity = def("Seal of Unity");
const shen = free("Shen - Kinkou");
const scout = free("Soaring Scout");
const gloryseeker = free("Trifarian Gloryseeker");
const captain = free("Vanguard Captain");
const vengeance = free("Vengeance");
const viktor = free("Viktor - Leader");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const rune = def("Order Rune");
const bodyRune = def("Body Rune");
const defs = {
  ...TOKEN_DEFINITIONS,
  ...Object.fromEntries(
    [
      showstopper,
      leeSin,
      darius,
      facebreaker,
      fiora,
      forge,
      grand,
      dragon,
      hiddenBlade,
      karma,
      leona,
      evangel,
      peak,
      salvage,
      sealUnity,
      shen,
      scout,
      gloryseeker,
      captain,
      vengeance,
      viktor,
      sergeant,
      gust,
      rune,
      bodyRune,
    ].map((card) => [card.id, card]),
  ),
};

type Game = ReturnType<typeof scenario>;
const providers = DEFAULT_RULES.effectProviders;

const idsOf = (game: Game, seat: Seat, zone: "hand" | "base" | "trash" | "mainDeck") =>
  game.state.players[seat][zone];
const named = (
  game: Game,
  seat: Seat,
  zone: "hand" | "base" | "trash" | "mainDeck",
  defId: string,
) => idsOf(game, seat, zone).filter((id) => game.state.cards[id]?.defId === defId);
const might = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);
const keywords = (game: Game, id: CardInstanceId) =>
  keywordsOf(game.state, game.defs, id, providers);
const field = (game: Game, index: 0 | 1) => game.state.battlefields[index]!;
const optionsOf = (game: Game): readonly CardInstanceId[] =>
  game.state.pendingDecision!.options as readonly CardInstanceId[];

function rejectionOf(run: () => unknown): IllegalIntentError {
  try {
    run();
  } catch (error) {
    if (error instanceof IllegalIntentError) return error;
    throw error;
  }
  throw new Error("The intent was accepted");
}

/** Passes Priority and answers decisions with `pick` until the Chain is empty. */
function drive(game: Game, pick: (decision: NonNullable<GameState["pendingDecision"]>) => unknown) {
  for (let guard = 0; guard < 80; guard++) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      game.decide(pick(decision));
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return;
  }
  throw new Error("The game did not settle");
}

/** Picks the first preferred group that the decision offers, or all options up to max. */
function choosePreferences(preferences: readonly (readonly CardInstanceId[])[]) {
  return (decision: NonNullable<GameState["pendingDecision"]>): unknown => {
    if (decision.kind === "chooseObjects") {
      const options = new Set(decision.options as readonly CardInstanceId[]);
      const found = preferences.find(
        (group) => group.length > 0 && group.every((id) => options.has(id)),
      );
      if (found) return [...found];
      const params = decision.params as { min?: number; max?: number } | undefined;
      const max = params?.max ?? 0;
      const min = params?.min ?? 0;
      const slice = [...options].slice(0, Math.max(min, Math.min(max, 1)));
      return slice;
    }
    if (decision.kind === "yesNo") return true;
    if (decision.kind === "orderItems") return [...(decision.options as readonly string[])];
    throw new Error(`Unexpected decision ${decision.kind}`);
  };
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

describe("order lot 4 (#314): registry and rules support", () => {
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

  it("supports Imperial Decree (#366) and leaves Symbol of the Solari out until #367", () => {
    expect(hasRulesScript("Imperial Decree")).toBe(true);
    expect(cardRulesSupport(findCatalogCard("Imperial Decree")!)).toBe(true);
    expect(hasRulesScript("Symbol of the Solari")).toBe(false);
    expect(cardRulesSupport(findCatalogCard("Symbol of the Solari")!)).toBe(false);
  });
});

describe("Showstopper: Buff a friendly unit in your base, then move it to a battlefield.", () => {
  it("buffs a friendly unit in the base and moves it to the chosen battlefield", () => {
    const game = scenario(
      { p1: { hand: [showstopper.id], base: [sergeant.id] }, p2: { base: [sergeant.id] } },
      defs,
      scripts,
    );
    const [unit] = named(game, "p1", "base", sergeant.id);
    const before = might(game, unit!);
    const [field0, field1] = [field(game, 0).card, field(game, 1).card];
    game.play(showstopper.id);
    drive(game, choosePreferences([[field1!], [field0!]]));
    expect(field(game, 1).units).toEqual([unit]);
    expect(field(game, 0).units).toHaveLength(0);
    expect(might(game, unit!)).toBe(before + 1);
    expect(game.state.cards[unit!]!.counters?.buff).toBe(1);
  });

  it("rejects a play with no friendly unit in the base", () => {
    const game = scenario(
      { p1: { hand: [showstopper.id] }, p2: { base: [sergeant.id] } },
      defs,
      scripts,
    );
    const [enemy] = named(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!]);
    expect(rejectionOf(() => game.play(showstopper.id)).code).toBe("no_legal_targets");
  });
});

describe("Lee Sin - Blind Monk: :rb_energy_1:, :rb_exhaust:: Buff a friendly unit.", () => {
  it("pays 1 Energy, exhausts the legend and buffs the chosen friendly unit", () => {
    const game = scenario(
      {
        p1: { legend: leeSin.id, base: [sergeant.id, sergeant.id], runes: [rune.id] },
      },
      defs,
      scripts,
    );
    const legend = game.state.players.p1.legendZone[0]!;
    const [first, second] = named(game, "p1", "base", sergeant.id);
    const [runeId] = named(game, "p1", "base", rune.id);
    const before = might(game, first!);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: legend,
      abilityId: "buffFriendly",
      payWith: [{ runeId: runeId!, ability: "exhaust" }],
    });
    drive(game, choosePreferences([[second!], [first!]]));
    expect(might(game, second!)).toBe(before + 1);
    expect(might(game, first!)).toBe(before);
    expect(game.state.cards[legend]!.exhausted).toBe(true);
    expect(game.state.cards[runeId!]!.exhausted).toBe(true);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: legend,
          abilityId: "buffFriendly",
        }),
      ).code,
    ).toBe("card_exhausted");
  });

  it("rejects a friendly target when none exists", () => {
    const game = scenario({ p1: { legend: leeSin.id, runes: [rune.id] } }, defs, scripts);
    const legend = game.state.players.p1.legendZone[0]!;
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: legend,
          abilityId: "buffFriendly",
        }),
      ).code,
    ).toBe("no_legal_targets");
  });
});

describe("Darius - Executioner: [Legion] ready and other friendly units have +1 Might here.", () => {
  it("readies itself only when another card was played this turn", () => {
    const legioned = scenario({ p1: { hand: [sergeant.id, darius.id] } }, defs, scripts);
    legioned.play(sergeant.id);
    legioned.play(darius.id);
    drive(legioned, choosePreferences([]));
    const [dariusUnit] = named(legioned, "p1", "base", darius.id);
    expect(legioned.state.cards[dariusUnit!]!.exhausted).toBe(false);

    const alone = scenario({ p1: { hand: [darius.id] } }, defs, scripts);
    alone.play(darius.id);
    drive(alone, choosePreferences([]));
    const [solo] = named(alone, "p1", "base", darius.id);
    expect(alone.state.cards[solo!]!.exhausted).toBe(true);
  });

  it("gives other friendly units at the same Location +1 Might, not itself nor enemies", () => {
    const game = scenario(
      { p1: { base: [darius.id, sergeant.id] }, p2: { base: [sergeant.id] } },
      defs,
      scripts,
    );
    const [dariusUnit] = named(game, "p1", "base", darius.id);
    const [ally] = named(game, "p1", "base", sergeant.id);
    const [enemy] = named(game, "p2", "base", sergeant.id);
    const printed = def("Vanguard Sergeant").might!;
    expect(might(game, ally!)).toBe(printed + 1);
    expect(might(game, dariusUnit!)).toBe(def("Darius - Executioner").might);
    expect(might(game, enemy!)).toBe(printed);
  });
});

describe("Facebreaker: [Hidden]. [Action]. Stun a friendly unit and an enemy unit at the same battlefield.", () => {
  it("stuns one friendly and one enemy unit at the chosen battlefield", () => {
    const game = scenario(
      {
        p1: { hand: [facebreaker.id], base: [sergeant.id, sergeant.id] },
        p2: { base: [sergeant.id, sergeant.id] },
      },
      defs,
      scripts,
    );
    const [friendlyA, friendlyB] = named(game, "p1", "base", sergeant.id);
    const [enemyA, enemyB] = named(game, "p2", "base", sergeant.id);
    const field0 = field(game, 0).card;
    game.edit((draft) => {
      draft.players.p1.base = [];
      draft.players.p2.base = [];
      draft.battlefields[0]!.units = [friendlyA!, friendlyB!, enemyA!, enemyB!];
      draft.battlefields[0]!.controller = "p1";
    });
    game.play(facebreaker.id);
    drive(game, choosePreferences([[field0!], [friendlyB!], [enemyB!], [friendlyA!], [enemyA!]]));
    expect(game.state.cards[friendlyB!]!.stunned).toBe(true);
    expect(game.state.cards[friendlyA!]!.stunned).toBeUndefined();
    expect(game.state.cards[enemyB!]!.stunned).toBe(true);
    expect(game.state.cards[enemyA!]!.stunned).toBeUndefined();
    expect(field(game, 1).units).toHaveLength(0);
  });

  it("rejects a battlefield with no friendly unit or no enemy unit", () => {
    const noFriendly = scenario(
      { p1: { hand: [facebreaker.id] }, p2: { base: [sergeant.id] } },
      defs,
      scripts,
    );
    const [enemy] = named(noFriendly, "p2", "base", sergeant.id);
    placeAt(noFriendly, 0, "p2", [enemy!]);
    expect(rejectionOf(() => noFriendly.play(facebreaker.id)).code).toBe("no_legal_targets");

    const noEnemy = scenario(
      { p1: { hand: [facebreaker.id], base: [sergeant.id] } },
      defs,
      scripts,
    );
    const [friendly] = named(noEnemy, "p1", "base", sergeant.id);
    placeAt(noEnemy, 0, "p1", [friendly!]);
    expect(rejectionOf(() => noEnemy.play(facebreaker.id)).code).toBe("no_legal_targets");
  });

  it("has [Hidden] and [Action], can be hidden, and is an Action for timing", () => {
    const game = scenario({ p1: { hand: [facebreaker.id] }, p2: {} }, defs, scripts);
    game.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
      draft.runePools.p1.universal = 1;
    });
    const [card] = named(game, "p1", "hand", facebreaker.id);
    expect(keywords(game, card!).map(({ id }) => id)).toEqual(
      expect.arrayContaining(["hidden", "action"]),
    );
    game.apply({
      type: "hide",
      seat: "p1",
      cardId: card!,
      battlefieldId: field(game, 0).card,
    });
    expect(field(game, 0).facedown).not.toBeNull();

    const timing = scenario({ p1: { hand: [facebreaker.id] } }, defs, scripts);
    timing.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p1";
    });
    expect(rejectionOf(() => timing.play(facebreaker.id, { seat: "p1" })).code).toBe(
      "invalid_timing",
    );
  });
});

describe("Fiora - Victorious: While I'm Mighty, I have Deflect, Ganking, and Shield.", () => {
  it("has none at 4 Might and all three at 5+ Might", () => {
    const game = scenario({ p1: { hand: [showstopper.id], base: [fiora.id] } }, defs, scripts);
    const [unit] = named(game, "p1", "base", fiora.id);
    expect(keywords(game, unit!)).toEqual([]);
    game.play(showstopper.id);
    drive(game, choosePreferences([[field(game, 1).card], [field(game, 0).card]]));
    expect(might(game, unit!)).toBe(5);
    expect(
      keywords(game, unit!)
        .map(({ id }) => id)
        .sort(),
    ).toEqual(["deflect", "ganking", "shield"]);
    game.edit((draft) => {
      delete draft.cards[unit!]!.counters;
    });
    expect(might(game, unit!)).toBe(4);
    expect(keywords(game, unit!)).toEqual([]);
  });
});

describe("Forge of the Future: play a Recruit when played; Kill this: Recycle up to 4 cards.", () => {
  it("plays a 1 Might Recruit token into your base when played", () => {
    const game = scenario({ p1: { hand: [forge.id] } }, defs, scripts);
    game.play(forge.id);
    drive(game, choosePreferences([]));
    expect(named(game, "p1", "base", forge.id)).toHaveLength(1);
    const tokens = named(game, "p1", "base", "token:Recruit");
    expect(tokens).toHaveLength(1);
    expect(might(game, tokens[0]!)).toBe(1);
  });

  it("can be activated with an empty trash to kill itself and recycle nothing", () => {
    const game = scenario({ p1: { base: [forge.id] } }, defs, scripts);
    const [gear] = named(game, "p1", "base", forge.id);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "killRecycle",
    });
    drive(game, choosePreferences([]));
    expect(named(game, "p1", "trash", forge.id)).toHaveLength(1);
    expect(game.state.players.p1.mainDeck).toHaveLength(0);
  });

  it("kills itself and recycles up to 4 cards from the trashes, letting the player choose how many", () => {
    const game = scenario(
      {
        p1: { base: [forge.id], hand: [gust.id, gust.id, gust.id, gust.id, gust.id] },
        p2: { hand: [gust.id] },
      },
      defs,
      scripts,
    );
    const [gear] = named(game, "p1", "base", forge.id);
    const cards = [...idsOf(game, "p1", "hand"), ...idsOf(game, "p2", "hand")];
    const [pickedA, pickedB] = cards;
    game.edit((draft) => {
      draft.players.p1.trash.push(...draft.players.p1.hand);
      draft.players.p1.hand = [];
      draft.players.p2.trash.push(...draft.players.p2.hand);
      draft.players.p2.hand = [];
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "killRecycle",
    });
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      params: { min: 0, max: 4 },
    });
    expect(optionsOf(game)).toHaveLength(6);
    game.decide([pickedA!, pickedB!]);
    drive(game, choosePreferences([[pickedB!, pickedA!]]));
    expect(named(game, "p1", "trash", forge.id)).toHaveLength(1);
    expect(game.state.players.p1.mainDeck.map((id) => game.state.cards[id]!.defId)).toEqual([
      gust.id,
      gust.id,
    ]);
    expect(game.state.players.p1.mainDeck).toHaveLength(2);
  });
});

describe("Grand Strategem: [Action]. Give friendly units +5 Might this turn.", () => {
  it("gives every friendly unit +5 Might and no enemy unit", () => {
    const game = scenario(
      { p1: { hand: [grand.id], base: [sergeant.id, sergeant.id] }, p2: { base: [sergeant.id] } },
      defs,
      scripts,
    );
    const [allyA, allyB] = named(game, "p1", "base", sergeant.id);
    const [enemy] = named(game, "p2", "base", sergeant.id);
    const before = might(game, allyA!);
    game.play(grand.id);
    drive(game, choosePreferences([]));
    expect(might(game, allyA!)).toBe(before + 5);
    expect(might(game, allyB!)).toBe(before + 5);
    expect(might(game, enemy!)).toBe(before);
  });

  it("is an [Action]: cannot be played on the opponent's turn", () => {
    const game = scenario({ p1: { hand: [grand.id] } }, defs, scripts);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p1";
    });
    expect(rejectionOf(() => game.play(grand.id, { seat: "p1" })).code).toBe("invalid_timing");
  });
});

describe("Harnessed Dragon: When you play me, kill an enemy unit.", () => {
  it("kills the chosen enemy unit when played", () => {
    const game = scenario(
      { p1: { hand: [dragon.id] }, p2: { base: [sergeant.id, sergeant.id] } },
      defs,
      scripts,
    );
    const [first, second] = named(game, "p2", "base", sergeant.id);
    game.play(dragon.id);
    drive(game, choosePreferences([[second!], [first!]]));
    expect(game.state.cards[second!]).toBeUndefined();
    expect(named(game, "p2", "trash", sergeant.id)).toHaveLength(1);
    expect(named(game, "p2", "base", sergeant.id)).toEqual([first]);
  });

  it("still enters when there is no enemy unit to kill", () => {
    const game = scenario({ p1: { hand: [dragon.id] } }, defs, scripts);
    game.play(dragon.id);
    drive(game, choosePreferences([]));
    expect(named(game, "p1", "base", dragon.id)).toHaveLength(1);
  });
});

describe("Hidden Blade: [Hidden]. [Action]. Kill a unit at a battlefield; its controller draws 2.", () => {
  it("kills an enemy unit at a battlefield and its controller (the opponent) draws 2", () => {
    const game = scenario(
      {
        p1: { hand: [hiddenBlade.id], mainDeck: [gust.id, gust.id] },
        p2: { base: [sergeant.id], mainDeck: [gust.id, gust.id, gust.id] },
      },
      defs,
      scripts,
    );
    const [enemy] = named(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!]);
    game.play(hiddenBlade.id);
    drive(game, choosePreferences([[enemy!]]));
    expect(game.state.cards[enemy!]).toBeUndefined();
    expect(named(game, "p2", "hand", gust.id)).toHaveLength(2);
    expect(named(game, "p1", "hand", gust.id)).toHaveLength(0);
  });

  it("makes the caster draw 2 when the killed unit is friendly", () => {
    const game = scenario(
      {
        p1: { hand: [hiddenBlade.id], base: [sergeant.id], mainDeck: [gust.id, gust.id] },
        p2: { mainDeck: [gust.id, gust.id] },
      },
      defs,
      scripts,
    );
    const [ally] = named(game, "p1", "base", sergeant.id);
    placeAt(game, 0, "p1", [ally!]);
    game.play(hiddenBlade.id);
    drive(game, choosePreferences([[ally!]]));
    expect(game.state.cards[ally!]).toBeUndefined();
    expect(named(game, "p1", "hand", gust.id)).toHaveLength(2);
    expect(named(game, "p2", "hand", gust.id)).toHaveLength(0);
  });

  it("does nothing when its target left the battlefield before it resolved", () => {
    const game = scenario(
      {
        p1: { hand: [hiddenBlade.id], mainDeck: [gust.id, gust.id] },
        p2: {
          base: [gloryseeker.id],
          hand: [gust.id],
          mainDeck: [gust.id, gust.id],
        },
      },
      defs,
      scripts,
    );
    const [enemy] = named(game, "p2", "base", gloryseeker.id);
    placeAt(game, 0, "p2", [enemy!]);
    game.play(hiddenBlade.id);
    // The opponent returns the target to hand in response with a Reaction.
    game.apply({ type: "passPriority", seat: "p1" });
    game.play(gust.id, { seat: "p2" });
    drive(game, choosePreferences([]));
    expect(game.state.players.p1.mainDeck).toHaveLength(2);
    expect(game.state.players.p2.mainDeck).toHaveLength(2);
    expect(named(game, "p2", "hand", gloryseeker.id)).toHaveLength(1);
  });

  it("rejects a unit only in a base and is an [Action] for timing", () => {
    const inBase = scenario(
      { p1: { hand: [hiddenBlade.id] }, p2: { base: [sergeant.id] } },
      defs,
      scripts,
    );
    expect(rejectionOf(() => inBase.play(hiddenBlade.id)).code).toBe("no_legal_targets");

    const timing = scenario({ p1: { hand: [hiddenBlade.id] } }, defs, scripts);
    timing.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p1";
    });
    expect(rejectionOf(() => timing.play(hiddenBlade.id, { seat: "p1" })).code).toBe(
      "invalid_timing",
    );
  });

  it("has [Hidden] and can be hidden with real hide intent", () => {
    const game = scenario({ p1: { hand: [hiddenBlade.id] } }, defs, scripts);
    const [card] = named(game, "p1", "hand", hiddenBlade.id);
    expect(keywords(game, card!).map(({ id }) => id)).toEqual(
      expect.arrayContaining(["hidden", "action"]),
    );
    game.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
      draft.runePools.p1.universal = 1;
    });
    game.apply({
      type: "hide",
      seat: "p1",
      cardId: card!,
      battlefieldId: field(game, 0).card,
    });
    expect(field(game, 0).facedown).not.toBeNull();
  });
});

describe("Karma - Channeler: [Vision]. When you recycle one or more cards, buff a friendly unit.", () => {
  it("buffs a friendly unit when Vision recycles a card", () => {
    const game = scenario(
      {
        p1: { hand: [karma.id], base: [sergeant.id], mainDeck: [gust.id, gust.id] },
        p2: { mainDeck: [gust.id] },
      },
      defs,
      scripts,
    );
    const [ally] = named(game, "p1", "base", sergeant.id);
    const before = might(game, ally!);
    game.play(karma.id);
    const top = idsOf(game, "p1", "mainDeck")[0]!;
    drive(game, (decision) => {
      if (decision.kind === "chooseObjects" && optionsOf(game).includes(top)) return [top];
      if (decision.kind === "chooseObjects") return [ally!];
      return choosePreferences([])(decision);
    });
    expect(might(game, ally!)).toBe(before + 1);
    expect(game.state.cards[ally!]!.counters?.buff).toBe(1);
    expect(named(game, "p1", "base", karma.id)).toHaveLength(1);
  });

  it("does not buff when Vision keeps the card on top", () => {
    const game = scenario(
      {
        p1: { hand: [karma.id], base: [sergeant.id], mainDeck: [gust.id] },
        p2: { mainDeck: [gust.id] },
      },
      defs,
      scripts,
    );
    const [ally] = named(game, "p1", "base", sergeant.id);
    const before = might(game, ally!);
    game.play(karma.id);
    drive(game, (decision) => {
      if (decision.kind === "chooseObjects") return [];
      return choosePreferences([])(decision);
    });
    expect(might(game, ally!)).toBe(before);
    expect(game.state.cards[ally!]!.counters).toBeUndefined();
  });
});

describe("Leona - Determined: [Shield]. When I attack, stun an enemy unit here.", () => {
  it("has Shield and stuns an enemy unit at the attacked battlefield", () => {
    const game = scenario(
      { p1: { base: [leona.id] }, p2: { base: [sergeant.id, sergeant.id] } },
      defs,
      scripts,
    );
    const [attacker] = named(game, "p1", "base", leona.id);
    const [here, away] = named(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [here!]);
    expect(keywords(game, attacker!).map(({ id }) => id)).toEqual(["shield"]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [attacker!],
      destination: { kind: "battlefield", id: field(game, 0).card },
    });
    drive(game, choosePreferences([[here!], [away!]]));
    expect(game.state.cards[here!]!.stunned).toBe(true);
    expect(game.state.cards[away!]!.stunned).toBeUndefined();
  });
});

describe("Machine Evangel: [Deathknell] — Play three 1 Might Recruit unit tokens into your base.", () => {
  it("plays three Recruit tokens into its controller's base when it dies", () => {
    const game = scenario({ p1: { base: [evangel.id], hand: [vengeance.id] } }, defs, scripts);
    const [unit] = named(game, "p1", "base", evangel.id);
    game.play(vengeance.id);
    drive(game, choosePreferences([[unit!]]));
    expect(game.state.cards[unit!]).toBeUndefined();
    const tokens = named(game, "p1", "base", "token:Recruit");
    expect(tokens).toHaveLength(3);
    for (const token of tokens) expect(might(game, token)).toBe(1);
  });
});

describe("Peak Guardian: When you play me, buff me; if at a battlefield, buff all other friendly units there.", () => {
  it("buffs only itself when played to the base", () => {
    const game = scenario({ p1: { hand: [peak.id], base: [sergeant.id] } }, defs, scripts);
    const [ally] = named(game, "p1", "base", sergeant.id);
    const before = might(game, ally!);
    game.play(peak.id);
    drive(game, choosePreferences([]));
    const [guardian] = named(game, "p1", "base", peak.id);
    expect(game.state.cards[guardian!]!.counters?.buff).toBe(1);
    expect(might(game, guardian!)).toBe(6);
    expect(game.state.cards[ally!]!.counters).toBeUndefined();
    expect(might(game, ally!)).toBe(before);
  });

  it("buffs itself and all other friendly units at the battlefield, not enemies nor the base", () => {
    const game = scenario(
      {
        p1: { hand: [peak.id], base: [sergeant.id, sergeant.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
      scripts,
    );
    const [here, inBase] = named(game, "p1", "base", sergeant.id);
    const [enemy] = named(game, "p2", "base", sergeant.id);
    const field0 = field(game, 0).card;
    placeAt(game, 0, "p1", [here!]);
    game.edit((draft) => {
      draft.battlefields[0]!.units.push(enemy!);
      draft.players.p2.base = draft.players.p2.base.filter((id) => id !== enemy);
      draft.battlefields[0]!.controller = "p1";
    });
    const beforeHere = might(game, here!);
    const beforeBase = might(game, inBase!);
    const beforeEnemy = might(game, enemy!);
    game.play(peak.id, { location: { kind: "battlefield", id: field0 } });
    drive(game, choosePreferences([]));
    const [guardian] = named(game, "p1", "base", peak.id).concat(
      field(game, 0).units.filter((id) => game.state.cards[id]!.defId === peak.id),
    );
    expect(game.state.cards[guardian!]!.counters?.buff).toBe(1);
    expect(might(game, here!)).toBe(beforeHere + 1);
    expect(might(game, inBase!)).toBe(beforeBase);
    expect(might(game, enemy!)).toBe(beforeEnemy);
    expect(game.state.cards[inBase!]!.counters).toBeUndefined();
    expect(game.state.cards[enemy!]!.counters).toBeUndefined();
  });
});

describe("Salvage: [Action]. You may kill a gear. Draw 1.", () => {
  it("draws 1 and kills a gear when the optional kill is accepted", () => {
    const game = scenario(
      { p1: { hand: [salvage.id], base: [sealUnity.id], mainDeck: [gust.id] } },
      defs,
      scripts,
    );
    const [gear] = named(game, "p1", "base", sealUnity.id);
    game.play(salvage.id);
    let asked = false;
    drive(game, (decision) => {
      if (decision.kind === "yesNo") {
        asked = true;
        return true;
      }
      return choosePreferences([[gear!]])(decision);
    });
    expect(asked).toBe(true);
    expect(game.state.cards[gear!]).toBeUndefined();
    expect(named(game, "p1", "trash", sealUnity.id)).toHaveLength(1);
    expect(named(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("still draws 1 when the optional kill is declined", () => {
    const game = scenario(
      { p1: { hand: [salvage.id], base: [sealUnity.id], mainDeck: [gust.id] } },
      defs,
      scripts,
    );
    const [gear] = named(game, "p1", "base", sealUnity.id);
    game.play(salvage.id);
    drive(game, (decision) => {
      if (decision.kind === "yesNo") return false;
      return choosePreferences([])(decision);
    });
    expect(named(game, "p1", "base", sealUnity.id)).toEqual([gear]);
    expect(named(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("rejects a play when there is no gear to target", () => {
    const game = scenario({ p1: { hand: [salvage.id], mainDeck: [gust.id] } }, defs, scripts);
    expect(rejectionOf(() => game.play(salvage.id)).code).toBe("no_legal_targets");
  });

  it("is an [Action]: cannot be played on the opponent's turn", () => {
    const game = scenario({ p1: { hand: [salvage.id] } }, defs, scripts);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p1";
    });
    expect(rejectionOf(() => game.play(salvage.id, { seat: "p1" })).code).toBe("invalid_timing");
  });
});

describe("Seal of Unity: :rb_exhaust:: [Reaction] — [Add] :rb_rune_order:.", () => {
  it("adds 1 Order Power and exhausts itself", () => {
    const game = scenario({ p1: { base: [sealUnity.id] } }, defs, scripts);
    const [gear] = named(game, "p1", "base", sealUnity.id);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "addOrder",
    });
    expect(game.state.runePools.p1.power.order).toBe(1);
    expect(game.state.cards[gear!]!.exhausted).toBe(true);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: gear!,
          abilityId: "addOrder",
        }),
      ).code,
    ).toBe("card_exhausted");
  });

  it("is a [Reaction]: works on the opponent's turn", () => {
    const game = scenario({ p1: { base: [sealUnity.id] } }, defs, scripts);
    const [gear] = named(game, "p1", "base", sealUnity.id);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "addOrder",
    });
    expect(game.state.runePools.p1.power.order).toBe(1);
  });
});

describe("Shen - Kinkou: [Reaction]. [Shield 2]. [Tank].", () => {
  it("carries Reaction, Shield 2 and Tank", () => {
    const game = scenario({ p1: { base: [shen.id] } }, defs, scripts);
    const [unit] = named(game, "p1", "base", shen.id);
    expect(keywords(game, unit!)).toEqual([
      { id: "reaction" },
      { id: "shield", value: 2 },
      { id: "tank" },
    ]);
  });
});

describe("Soaring Scout: [Deathknell] — Channel 1 rune exhausted.", () => {
  it("channels one exhausted rune when it dies", () => {
    const game = scenario(
      {
        p1: { base: [scout.id], hand: [vengeance.id], runeDeck: [rune.id, rune.id] },
      },
      defs,
      scripts,
    );
    const [unit] = named(game, "p1", "base", scout.id);
    const runesBefore = game.state.players.p1.runeDeck.length;
    game.play(vengeance.id);
    drive(game, choosePreferences([[unit!]]));
    expect(game.state.cards[unit!]).toBeUndefined();
    expect(game.state.players.p1.runeDeck).toHaveLength(runesBefore - 1);
    const channeled = named(game, "p1", "base", rune.id);
    expect(channeled).toHaveLength(1);
    expect(game.state.cards[channeled[0]!]!.exhausted).toBe(true);
  });
});

describe("Trifarian Gloryseeker: [Legion] — When you play me, buff me.", () => {
  it("buffs itself only when another card was played this turn", () => {
    const legioned = scenario({ p1: { hand: [sergeant.id, gloryseeker.id] } }, defs, scripts);
    legioned.play(sergeant.id);
    legioned.play(gloryseeker.id);
    drive(legioned, choosePreferences([]));
    const [unit] = named(legioned, "p1", "base", gloryseeker.id);
    expect(might(legioned, unit!)).toBe(3);
    expect(legioned.state.cards[unit!]!.counters?.buff).toBe(1);

    const alone = scenario({ p1: { hand: [gloryseeker.id] } }, defs, scripts);
    alone.play(gloryseeker.id);
    drive(alone, choosePreferences([]));
    const [solo] = named(alone, "p1", "base", gloryseeker.id);
    expect(might(alone, solo!)).toBe(2);
    expect(alone.state.cards[solo!]!.counters).toBeUndefined();
  });
});

describe("Vanguard Captain: [Legion] — When you play me, play two 1 Might Recruit tokens here.", () => {
  it("plays two Recruits at the battlefield it was played to when another card was played", () => {
    const game = scenario({ p1: { hand: [sergeant.id, captain.id] } }, defs, scripts);
    const field0 = field(game, 0).card;
    game.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
    });
    game.play(sergeant.id, { location: { kind: "battlefield", id: field0 } });
    game.play(captain.id, { location: { kind: "battlefield", id: field0 } });
    drive(game, choosePreferences([]));
    expect(named(game, "p1", "base", captain.id)).toHaveLength(0);
    const tokens = field(game, 0).units.filter(
      (id) => game.state.cards[id]!.defId === "token:Recruit",
    );
    expect(tokens).toHaveLength(2);
    for (const token of tokens) {
      expect(might(game, token)).toBe(1);
      expect(game.state.cards[token]!.exhausted).toBe(true);
    }
  });

  it("does not trigger when it is the first card played this turn", () => {
    const game = scenario({ p1: { hand: [captain.id] } }, defs, scripts);
    game.play(captain.id);
    drive(game, choosePreferences([]));
    expect(named(game, "p1", "base", "token:Recruit")).toHaveLength(0);
  });
});

describe("Vengeance: Kill a unit.", () => {
  it("kills the chosen unit, friendly or enemy, and rejects a board with no units", () => {
    const game = scenario(
      { p1: { hand: [vengeance.id], base: [sergeant.id] }, p2: { base: [sergeant.id] } },
      defs,
      scripts,
    );
    const [ally] = named(game, "p1", "base", sergeant.id);
    const [enemy] = named(game, "p2", "base", sergeant.id);
    game.play(vengeance.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([ally, enemy].sort());
    game.decide([enemy!]);
    drive(game, choosePreferences([]));
    expect(game.state.cards[enemy!]).toBeUndefined();
    expect(named(game, "p1", "base", sergeant.id)).toHaveLength(1);

    const empty = scenario({ p1: { hand: [vengeance.id] } }, defs, scripts);
    expect(rejectionOf(() => empty.play(vengeance.id)).code).toBe("no_legal_targets");
  });
});

describe("Viktor - Leader: When another non-Recruit unit you control dies, play a Recruit into your base.", () => {
  it("plays a Recruit when another friendly non-Recruit unit dies", () => {
    const game = scenario(
      { p1: { base: [viktor.id, sergeant.id], hand: [vengeance.id] } },
      defs,
      scripts,
    );
    const [ally] = named(game, "p1", "base", sergeant.id);
    game.play(vengeance.id);
    drive(game, choosePreferences([[ally!]]));
    expect(named(game, "p1", "base", "token:Recruit")).toHaveLength(1);
  });

  it("does not trigger for Viktor itself, an enemy unit, or a Recruit token", () => {
    const self = scenario({ p1: { base: [viktor.id], hand: [vengeance.id] } }, defs, scripts);
    const [viktorUnit] = named(self, "p1", "base", viktor.id);
    self.play(vengeance.id);
    drive(self, choosePreferences([[viktorUnit!]]));
    expect(named(self, "p1", "base", "token:Recruit")).toHaveLength(0);

    const enemy = scenario(
      { p1: { base: [viktor.id], hand: [vengeance.id] }, p2: { base: [sergeant.id] } },
      defs,
      scripts,
    );
    const [enemyUnit] = named(enemy, "p2", "base", sergeant.id);
    enemy.play(vengeance.id);
    drive(enemy, choosePreferences([[enemyUnit!]]));
    expect(named(enemy, "p1", "base", "token:Recruit")).toHaveLength(0);

    const recruit = scenario(
      { p1: { base: [viktor.id, evangel.id], hand: [vengeance.id, vengeance.id] } },
      defs,
      scripts,
    );
    const [evangelUnit] = named(recruit, "p1", "base", evangel.id);
    recruit.play(vengeance.id);
    drive(recruit, (decision) => {
      if (decision.kind === "chooseObjects") {
        const options = optionsOf(recruit);
        const tokens = options.filter((id) => recruit.state.cards[id]?.defId === "token:Recruit");
        return tokens.length > 0 ? [tokens[0]!] : [evangelUnit!];
      }
      return choosePreferences([])(decision);
    });
    // First Vengeance killed Machine Evangel: Viktor made 1 Recruit and its Deathknell made 3.
    expect(named(recruit, "p1", "base", "token:Recruit")).toHaveLength(4);
    const token = named(recruit, "p1", "base", "token:Recruit")[0]!;
    recruit.play(vengeance.id);
    drive(recruit, (decision) => {
      if (decision.kind === "chooseObjects") return [token];
      return choosePreferences([])(decision);
    });
    expect(named(recruit, "p1", "base", "token:Recruit")).toHaveLength(3);
  });
});

describe("replay and hidden information", () => {
  it("a lot scenario replays to the same state", () => {
    const run = () => {
      const game = scenario(
        {
          p1: { hand: [showstopper.id, grand.id], base: [sergeant.id, fiora.id] },
          p2: { base: [sergeant.id] },
        },
        defs,
        scripts,
      );
      game.play(showstopper.id);
      drive(game, choosePreferences([[field(game, 0).card]]));
      game.play(grand.id);
      drive(game, choosePreferences([]));
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });

  it("the opponent's projection hides cards in the other player's hand", () => {
    const game = scenario({ p1: { hand: [dragon.id, hiddenBlade.id] } }, defs, scripts);
    const view = projectState(game.state, "p2");
    expect(view.players.p1.hand).toHaveLength(2);
    for (const id of view.players.p1.hand) {
      expect(view.cards[id]!.defId).not.toBe(dragon.id);
      expect(view.cards[id]!.defId).not.toBe(hiddenBlade.id);
    }
  });
});
