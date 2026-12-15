import { describe, expect, it } from "vitest";
import { findCatalogCard, hasRulesScript, cardRulesSupport } from "@/lib/sim/cards";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import {
  DEFAULT_RULES,
  IllegalIntentError,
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
import { IRON_BALLISTA } from "@/lib/sim/scripts/cards/iron-ballista";
import { JINX_DEMOLITIONIST } from "@/lib/sim/scripts/cards/jinx-demolitionist";
import { KAISA_SURVIVOR } from "@/lib/sim/scripts/cards/kaisa-survivor";
import { LEGION_REARGUARD } from "@/lib/sim/scripts/cards/legion-rearguard";
import { MAGMA_WURM } from "@/lib/sim/scripts/cards/magma-wurm";
import { SCRAPYARD_CHAMPION } from "@/lib/sim/scripts/cards/scrapyard-champion";
import { SEAL_OF_RAGE } from "@/lib/sim/scripts/cards/seal-of-rage";
import { SUN_DISC } from "@/lib/sim/scripts/cards/sun-disc";
import { THERMO_BEAM } from "@/lib/sim/scripts/cards/thermo-beam";
import { VAYNE_HUNTER } from "@/lib/sim/scripts/cards/vayne-hunter";
import { VOID_SEEKER } from "@/lib/sim/scripts/cards/void-seeker";
import { VOLIBEAR_FURIOUS } from "@/lib/sim/scripts/cards/volibear-furious";
import { scenario } from "./harness";

/** Lote OGN/fury 1 (#311): as 12 cartas expressáveis na DSL atual. */
const LOT = [
  IRON_BALLISTA,
  JINX_DEMOLITIONIST,
  KAISA_SURVIVOR,
  LEGION_REARGUARD,
  MAGMA_WURM,
  SCRAPYARD_CHAMPION,
  SEAL_OF_RAGE,
  SUN_DISC,
  THERMO_BEAM,
  VAYNE_HUNTER,
  VOID_SEEKER,
  VOLIBEAR_FURIOUS,
];
const NAMES = LOT.map(({ name }) => name);
const scripts = [...BASIC_RUNE_SCRIPTS, ...LOT];

const def = (name: string): CardDefinition =>
  toCardDefinition(findCatalogCard(name)!, CARD_OVERRIDES, {});
const free = (name: string): CardDefinition => ({ ...def(name), energyCost: 0, powerCost: [] });

const ballista = free("Iron Ballista");
const jinx = free("Jinx - Demolitionist");
const kaisa = free("Kai'Sa - Survivor");
const rearguard = free("Legion Rearguard");
const wurm = free("Magma Wurm");
const scrapyard = free("Scrapyard Champion");
const seal = def("Seal of Rage");
const sunDisc = free("Sun Disc");
const thermo = free("Thermo Beam");
const vayne = free("Vayne - Hunter");
const seeker = free("Void Seeker");
const volibear = free("Volibear - Furious");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const incinerate = free("Incinerate");
const rune = def("Fury Rune");
const defs = Object.fromEntries(
  [
    ballista,
    jinx,
    kaisa,
    rearguard,
    wurm,
    scrapyard,
    seal,
    sunDisc,
    thermo,
    vayne,
    seeker,
    volibear,
    sergeant,
    gust,
    incinerate,
    rune,
  ].map((card) => [card.id, card]),
);

type Game = ReturnType<typeof scenario>;
const providers = DEFAULT_RULES.effectProviders;

const idsOf = (game: Game, seat: Seat, zone: "hand" | "base" | "trash" | "mainDeck") =>
  game.state.players[seat][zone];
const named = (game: Game, seat: Seat, zone: "hand" | "base" | "trash", defId: string) =>
  idsOf(game, seat, zone).filter((id) => game.state.cards[id]!.defId === defId);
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

/** Passes Priority until the Chain is empty or a decision appears. */
function settle(game: Game) {
  for (let guard = 0; guard < 20 && game.state.chain.items.length > 0; guard++) {
    if (game.state.pendingDecision !== null) return;
    game.passBoth();
  }
}

/** Passes Priority until the Chain is empty, failing on a pending decision. */
function resolveAll(game: Game) {
  for (let guard = 0; guard < 20 && game.state.chain.items.length > 0; guard++) {
    expect(game.state.pendingDecision).toBeNull();
    game.passBoth();
  }
  expect(game.state.chain.items).toHaveLength(0);
}

function optionsOf(game: Game): readonly CardInstanceId[] {
  return game.state.pendingDecision!.options as readonly CardInstanceId[];
}

/** Answers the pending decision with the canonical `decide` that `legalIntents` offers for `value`. */
function answer(game: Game, value: unknown) {
  const key = (v: unknown) => JSON.stringify(Array.isArray(v) ? [...v].sort() : v);
  const offer = legalIntents(game.state, game.state.pendingDecision!.seat, game.defs)
    .filter(
      (intent): intent is Extract<IntentInput, { type: "decide" }> => intent.type === "decide",
    )
    .find((intent) => key(intent.answer) === key(value));
  if (!offer) throw new Error(`No legal answer ${JSON.stringify(value)}`);
  return game.apply(offer);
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

describe("fury lot 1 (#311): registry and rules support", () => {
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
});

describe("Iron Ballista: This enters exhausted. :rb_exhaust:: Deal 2 to a unit at a battlefield.", () => {
  it("enters exhausted when played", () => {
    const game = scenario({ p1: { hand: [ballista.id] } }, defs, scripts);
    game.play(ballista.id);
    const [gear] = named(game, "p1", "base", ballista.id);
    expect(game.state.cards[gear!]).toMatchObject({ defId: ballista.id, exhausted: true });
  });

  it("deals 2 to a unit at a battlefield, exhausting itself", () => {
    const game = scenario(
      { p1: { base: [ballista.id] }, p2: { base: [sergeant.id] } },
      defs,
      scripts,
    );
    const [gear] = named(game, "p1", "base", ballista.id);
    const [enemy] = named(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!]);
    game.apply({ type: "activateAbility", seat: "p1", sourceId: gear!, abilityId: "dealTwo" });
    if (game.state.pendingDecision) game.decide([enemy]);
    game.passBoth();
    expect(damageOf(game, enemy!)).toBe(2);
    expect(game.state.cards[gear!]!.exhausted).toBe(true);
  });

  it("rejects a target in a base and an exhausted source", () => {
    const inBase = scenario(
      { p1: { base: [ballista.id] }, p2: { base: [sergeant.id] } },
      defs,
      scripts,
    );
    const [gear] = named(inBase, "p1", "base", ballista.id);
    expect(
      rejectionOf(() =>
        inBase.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: gear!,
          abilityId: "dealTwo",
        }),
      ).code,
    ).toBe("no_legal_targets");

    const two = scenario(
      { p1: { base: [ballista.id] }, p2: { base: [sergeant.id, sergeant.id] } },
      defs,
      scripts,
    );
    const [source] = named(two, "p1", "base", ballista.id);
    const enemies = named(two, "p2", "base", sergeant.id);
    placeAt(two, 0, "p2", enemies);
    two.edit((draft) => {
      draft.cards[source!]!.exhausted = true;
    });
    expect(
      rejectionOf(() =>
        two.apply({ type: "activateAbility", seat: "p1", sourceId: source!, abilityId: "dealTwo" }),
      ).code,
    ).toBe("card_exhausted");
  });
});

describe("Jinx - Demolitionist: [Accelerate]. [Assault 2]. When you play me, discard 2.", () => {
  it("has Accelerate and Assault 2", () => {
    const game = scenario({ p1: { base: [jinx.id] } }, defs, scripts);
    const [unit] = named(game, "p1", "base", jinx.id);
    expect(keywords(game, unit!)).toEqual([{ id: "accelerate" }, { id: "assault", value: 2 }]);
  });

  it("discards as many as it can with fewer cards in hand", () => {
    const game = scenario({ p1: { hand: [jinx.id, sergeant.id] } }, defs, scripts);
    game.play(jinx.id);
    game.passBoth();
    if (game.state.pendingDecision) game.decide(optionsOf(game));
    resolveAll(game);
    expect(idsOf(game, "p1", "trash")).toHaveLength(1);
  });

  it("discards 2 chosen cards when played", () => {
    const game = scenario(
      { p1: { hand: [jinx.id, sergeant.id, sergeant.id, gust.id] } },
      defs,
      scripts,
    );
    game.play(jinx.id);
    game.passBoth();
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      seat: "p1",
      params: { min: 2, max: 2 },
    });
    const options = optionsOf(game);
    expect(options).toHaveLength(3);
    game.decide(options.slice(0, 2));
    resolveAll(game);
    expect(named(game, "p1", "base", jinx.id)).toHaveLength(1);
    expect(idsOf(game, "p1", "trash")).toHaveLength(2);
    expect(idsOf(game, "p1", "hand")).toHaveLength(1);
  });
});

describe("Kai'Sa - Survivor: [Accelerate]. When I conquer, draw 1.", () => {
  it("has Accelerate", () => {
    const game = scenario({ p1: { base: [kaisa.id] } }, defs, scripts);
    const [unit] = named(game, "p1", "base", kaisa.id);
    expect(keywords(game, unit!)).toEqual([{ id: "accelerate" }]);
  });

  it("draws 1 when it conquers", () => {
    const game = scenario(
      { p1: { base: [kaisa.id], mainDeck: [gust.id] }, p2: { mainDeck: [gust.id] } },
      defs,
      scripts,
    );
    const [unit] = named(game, "p1", "base", kaisa.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit!],
      destination: { kind: "battlefield", id: bf(game, 0).card },
    });
    game.apply({ type: "passFocus", seat: "p1" });
    game.apply({ type: "passFocus", seat: "p2" });
    resolveAll(game);
    expect(bf(game, 0).controller).toBe("p1");
    expect(named(game, "p1", "hand", gust.id)).toHaveLength(1);
  });
});

describe("Legion Rearguard: [Accelerate]", () => {
  it("has Accelerate and enters ready only when the optional cost is paid", () => {
    const run = (pay: boolean) => {
      const game = scenario(
        { p1: { hand: [rearguard.id], runes: [rune.id, rune.id] } },
        defs,
        scripts,
      );
      game.play(rearguard.id);
      const asked = game.state.pendingDecision;
      if (asked === null)
        return {
          exhausted: named(game, "p1", "base", rearguard.id).map(
            (id) => game.state.cards[id]!.exhausted,
          ),
        };
      expect(asked).toMatchObject({ kind: "yesNo", seat: "p1" });
      answer(game, pay);
      const [unit] = named(game, "p1", "base", rearguard.id);
      return { exhausted: [game.state.cards[unit!]!.exhausted] };
    };
    expect(run(false).exhausted).toEqual([true]);
    expect(run(true).exhausted).toEqual([false]);
  });
});

describe("Magma Wurm: Other friendly units enter ready.", () => {
  it("makes another friendly unit enter ready, and does not ready itself", () => {
    const game = scenario({ p1: { hand: [sergeant.id], base: [wurm.id] } }, defs, scripts);
    game.play(sergeant.id);
    const [other] = named(game, "p1", "base", sergeant.id);
    expect(game.state.cards[other!]!.exhausted).toBe(false);

    const noWurm = scenario({ p1: { hand: [sergeant.id] } }, defs, scripts);
    noWurm.play(sergeant.id);
    const [alone] = named(noWurm, "p1", "base", sergeant.id);
    expect(noWurm.state.cards[alone!]!.exhausted).toBe(true);

    const selfPlay = scenario({ p1: { hand: [wurm.id] } }, defs, scripts);
    selfPlay.play(wurm.id);
    const [playedWurm] = named(selfPlay, "p1", "base", wurm.id);
    expect(selfPlay.state.cards[playedWurm!]!.exhausted).toBe(true);
  });
});

describe("Scrapyard Champion: [Legion] — When you play me, discard 2, then draw 2.", () => {
  it("triggers after another card was played this turn: discards 2 and draws 2", () => {
    const game = scenario(
      {
        p1: {
          hand: [sergeant.id, scrapyard.id, sergeant.id, sergeant.id, incinerate.id],
          mainDeck: [gust.id, gust.id],
        },
      },
      defs,
      scripts,
    );
    game.play(sergeant.id);
    game.play(scrapyard.id);
    game.passBoth();
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      params: { min: 2, max: 2 },
    });
    game.decide(optionsOf(game).slice(0, 2));
    resolveAll(game);
    expect(named(game, "p1", "hand", gust.id)).toHaveLength(2);
    expect(idsOf(game, "p1", "hand")).toHaveLength(3);
    expect(idsOf(game, "p1", "trash")).toHaveLength(2);
  });

  it("does not trigger when it is the first card played this turn", () => {
    const game = scenario(
      { p1: { hand: [scrapyard.id, sergeant.id, sergeant.id], mainDeck: [gust.id, gust.id] } },
      defs,
      scripts,
    );
    game.play(scrapyard.id);
    expect(game.state.pendingDecision).toBeNull();
    settle(game);
    expect(game.state.chain.items).toHaveLength(0);
    expect(named(game, "p1", "hand", gust.id)).toHaveLength(0);
    expect(idsOf(game, "p1", "trash")).toHaveLength(0);
  });
});

describe("Seal of Rage: :rb_exhaust:: [Reaction] — [Add] :rb_rune_fury:.", () => {
  it("adds 1 Fury Power and exhausts itself", () => {
    const game = scenario({ p1: { base: [seal.id] } }, defs, scripts);
    const [gear] = named(game, "p1", "base", seal.id);
    game.apply({ type: "activateAbility", seat: "p1", sourceId: gear!, abilityId: "addFury" });
    expect(game.state.runePools.p1.power.fury).toBe(1);
    expect(game.state.cards[gear!]!.exhausted).toBe(true);
    expect(
      rejectionOf(() =>
        game.apply({ type: "activateAbility", seat: "p1", sourceId: gear!, abilityId: "addFury" }),
      ).code,
    ).toBe("card_exhausted");
  });

  it("is a [Reaction]: works on the opponent's turn", () => {
    const game = scenario({ p1: { base: [seal.id] } }, defs, scripts);
    const [gear] = named(game, "p1", "base", seal.id);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
    });
    game.apply({ type: "activateAbility", seat: "p1", sourceId: gear!, abilityId: "addFury" });
    expect(game.state.runePools.p1.power.fury).toBe(1);
  });
});

describe("Sun Disc: :rb_exhaust:: [Legion] — The next unit you play this turn enters ready.", () => {
  it("cannot be activated without another card played this turn", () => {
    const game = scenario({ p1: { base: [sunDisc.id] } }, defs, scripts);
    const [gear] = named(game, "p1", "base", sunDisc.id);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: gear!,
          abilityId: "kw:legion:0",
        }),
      ).code,
    ).toBe("condition_not_met");
  });

  it("makes the next friendly unit enter ready, then expires after one use", () => {
    const game = scenario(
      { p1: { hand: [sergeant.id, sergeant.id, sergeant.id], base: [sunDisc.id] } },
      defs,
      scripts,
    );
    const [gear] = named(game, "p1", "base", sunDisc.id);
    game.play(sergeant.id);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "kw:legion:0",
    });
    game.passBoth();
    expect(game.state.cards[gear!]!.exhausted).toBe(true);
    game.play(sergeant.id);
    const units = named(game, "p1", "base", sergeant.id);
    const first = units.find((id) => game.state.cards[id]!.exhausted === false);
    expect(first).toBeDefined();
    game.play(sergeant.id);
    const last = named(game, "p1", "base", sergeant.id).at(-1)!;
    expect(game.state.cards[last]!.exhausted).toBe(true);
  });
});

describe("Thermo Beam: [Action]. Kill all gear.", () => {
  it("kills the gear of both players and leaves units", () => {
    const game = scenario(
      {
        p1: { hand: [thermo.id], base: [seal.id, sergeant.id] },
        p2: { base: [ballista.id, sergeant.id] },
      },
      defs,
      scripts,
    );
    game.play(thermo.id);
    game.passBoth();
    expect(named(game, "p1", "base", seal.id)).toHaveLength(0);
    expect(named(game, "p2", "base", ballista.id)).toHaveLength(0);
    expect(named(game, "p1", "base", sergeant.id)).toHaveLength(1);
    expect(named(game, "p2", "base", sergeant.id)).toHaveLength(1);
    expect(named(game, "p1", "trash", seal.id)).toHaveLength(1);
    expect(named(game, "p2", "trash", ballista.id)).toHaveLength(1);
  });

  it("is an [Action]: cannot be played on the opponent's turn", () => {
    const game = scenario({ p1: { hand: [thermo.id] } }, defs, scripts);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p1";
    });
    expect(rejectionOf(() => game.play(thermo.id, { seat: "p1" })).code).toBe("invalid_timing");
  });
});

describe("Vayne - Hunter: [Assault 3]. If an opponent controls a battlefield, I enter ready. When I conquer, you may pay :rb_energy_1: to return me to my owner's hand.", () => {
  it("has Assault 3 and enters ready only if an opponent controls a battlefield", () => {
    const withEnemy = scenario(
      { p1: { hand: [vayne.id] }, p2: { base: [sergeant.id] } },
      defs,
      scripts,
    );
    withEnemy.edit((draft) => {
      draft.battlefields[0]!.controller = "p2";
    });
    withEnemy.play(vayne.id);
    const [ready] = named(withEnemy, "p1", "base", vayne.id);
    expect(withEnemy.state.cards[ready!]!.exhausted).toBe(false);
    expect(keywords(withEnemy, ready!)).toEqual([{ id: "assault", value: 3 }]);

    const noEnemy = scenario({ p1: { hand: [vayne.id] } }, defs, scripts);
    noEnemy.play(vayne.id);
    const [exhausted] = named(noEnemy, "p1", "base", vayne.id);
    expect(noEnemy.state.cards[exhausted!]!.exhausted).toBe(true);
  });

  it("when it conquers, may pay 1 to return to hand or decline and stay", () => {
    const pay = scenario(
      { p1: { base: [vayne.id], runes: [rune.id] }, p2: { mainDeck: [gust.id] } },
      defs,
      scripts,
    );
    const [unit] = named(pay, "p1", "base", vayne.id);
    const [runeId] = named(pay, "p1", "base", rune.id);
    pay.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit!],
      destination: { kind: "battlefield", id: bf(pay, 0).card },
    });
    pay.apply({ type: "passFocus", seat: "p1" });
    pay.apply({ type: "passFocus", seat: "p2" });
    expect(pay.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    pay.decide(true, { payWith: [{ runeId: runeId!, ability: "exhaust" }] });
    resolveAll(pay);
    expect(named(pay, "p1", "hand", vayne.id)).toHaveLength(1);
    expect(pay.state.cards[runeId!]!.exhausted).toBe(true);

    const decline = scenario(
      { p1: { base: [vayne.id], runes: [rune.id] }, p2: { mainDeck: [gust.id] } },
      defs,
      scripts,
    );
    const [stayer] = named(decline, "p1", "base", vayne.id);
    decline.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [stayer!],
      destination: { kind: "battlefield", id: bf(decline, 0).card },
    });
    decline.apply({ type: "passFocus", seat: "p1" });
    decline.apply({ type: "passFocus", seat: "p2" });
    decline.decide(false);
    resolveAll(decline);
    expect(bf(decline, 0).units).toHaveLength(1);
    expect(named(decline, "p1", "base", vayne.id)).toHaveLength(0);
    expect(named(decline, "p1", "hand", vayne.id)).toHaveLength(0);
  });
});

describe("Void Seeker: [Action]. Deal 4 to a unit at a battlefield. Draw 1.", () => {
  it("deals 4, draws 1, and rejects a target only in a base", () => {
    const game = scenario(
      {
        p1: { hand: [seeker.id], mainDeck: [gust.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
      scripts,
    );
    const [enemy] = named(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!]);
    game.play(seeker.id);
    if (game.state.pendingDecision) game.decide([enemy]);
    game.passBoth();
    expect(game.state.cards[enemy!]).toBeUndefined();
    expect(named(game, "p1", "hand", gust.id)).toHaveLength(1);

    const inBase = scenario(
      { p1: { hand: [seeker.id] }, p2: { base: [sergeant.id] } },
      defs,
      scripts,
    );
    expect(rejectionOf(() => inBase.play(seeker.id)).code).toBe("no_legal_targets");
  });

  it("is an [Action]: cannot be played on the opponent's turn", () => {
    const game = scenario({ p1: { hand: [seeker.id] } }, defs, scripts);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p1";
    });
    expect(rejectionOf(() => game.play(seeker.id, { seat: "p1" })).code).toBe("invalid_timing");
  });
});

describe("Volibear - Furious: [Deflect 2]. When I attack, deal 5 damage split among any number of enemy units here.", () => {
  function attack() {
    const game = scenario(
      { p1: { base: [volibear.id] }, p2: { base: [sergeant.id, sergeant.id, sergeant.id] } },
      defs,
      scripts,
    );
    const [attacker] = named(game, "p1", "base", volibear.id);
    const [hereA, hereB, away] = named(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [hereA!, hereB!]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [attacker!],
      destination: { kind: "battlefield", id: bf(game, 0).card },
    });
    return { game, hereA: hereA!, hereB: hereB!, away: away! };
  }

  it("has Deflect 2", () => {
    const game = scenario({ p1: { base: [volibear.id] } }, defs, scripts);
    const [unit] = named(game, "p1", "base", volibear.id);
    expect(keywords(game, unit!)).toEqual([{ id: "deflect", value: 2 }]);
  });

  it("splits 5 among the chosen enemy units here, never an enemy in a base", () => {
    const { game, hereA, hereB, away } = attack();
    // Trigger picks its targets when finalized.
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([hereA, hereB].sort());
    game.decide([hereA, hereB]);
    settle(game);
    // 355.14: the division is chosen at resolution.
    expect(game.state.pendingDecision).toMatchObject({ kind: "distribute" });
    game.decide({ [hereA]: 2, [hereB]: 3 });
    resolveAll(game);
    expect(damageOf(game, hereA)).toBe(2);
    expect(damageOf(game, hereB)).toBe(3);
    expect(damageOf(game, away)).toBe(0);
  });
});

describe("replay and hidden information", () => {
  it("a lot scenario replays to the same state", () => {
    const run = () => {
      const game = scenario(
        {
          p1: { hand: [jinx.id, sergeant.id, sergeant.id, gust.id], base: [wurm.id] },
          p2: { base: [sergeant.id] },
        },
        defs,
        scripts,
      );
      game.play(jinx.id);
      game.passBoth();
      game.decide(optionsOf(game).slice(0, 2));
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });

  it("the opponent's projection hides cards in the other player's hand", () => {
    const game = scenario({ p1: { hand: [jinx.id, sergeant.id] } }, defs, scripts);
    const view = projectState(game.state, "p2");
    expect(view.players.p1.hand).toHaveLength(2);
    for (const id of view.players.p1.hand) {
      expect(view.cards[id]!.defId).not.toBe(jinx.id);
      expect(view.cards[id]!.defId).not.toBe(sergeant.id);
    }
  });
});
