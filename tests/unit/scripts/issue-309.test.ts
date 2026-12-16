import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import {
  DEFAULT_RULES,
  HIDDEN_DEF_ID,
  evaluateCondition,
  getMight,
  hashState,
  matchesFilter,
  moveCard,
  objectsMatching,
  projectState,
  type CardInstanceId,
  type EvalContext,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { conditionSchema, objectFilterSchema } from "@/lib/sim/scripts/schema";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  rejectionOf,
  resolveAll,
  settle,
  type Game,
} from "./lot-387/helpers";

const solariChief = free("Solari Chief");
const lacerate = free("Lacerate");
const barbara = free("Tomb-Raider Barbara");
const wizened = free("Wizened Elder");
const enGarde = free("En Garde");
const stareDown = free("Stare Down");
const angleShot = free("Angle Shot");
const jax = free("Jax - Grandmaster At Arms");
const pyke = free("Pyke - Returned");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const sunhawk = free("Solari Sunhawk");
const pitRookie = free("Pit Rookie");
const brutalizer = free("Brutalizer");
const gust = free("Gust");
const defs = defsOf(
  solariChief,
  lacerate,
  barbara,
  wizened,
  enGarde,
  stareDown,
  angleShot,
  jax,
  pyke,
  sergeant,
  poro,
  sunhawk,
  pitRookie,
  brutalizer,
  gust,
);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);

function ctx(game: Game, over: Partial<EvalContext> = {}): EvalContext {
  return {
    defs: game.defs,
    rules: DEFAULT_RULES,
    source: null,
    controller: "p1",
    bindings: {},
    ...over,
  };
}

const deck = (id: string, count = 5) => Array<string>(count).fill(id);

describe("issue #309: DSL schema for state/location predicates", () => {
  it("accepts stunned, buffed, equipped, attachedTo, sameControllerAs and countAtLocation", () => {
    const filter = {
      type: "unit" as const,
      stunned: true,
      buffed: true,
      equipped: true,
      attachedTo: { bound: "unit" },
      sameControllerAs: { bound: "chosen" },
    };
    expect(objectFilterSchema.parse(filter)).toEqual(filter);
    expect(objectFilterSchema.safeParse({ type: "unit", stunned: "yes" }).success).toBe(false);
    expect(objectFilterSchema.safeParse({ type: "unit", equipped: 1 }).success).toBe(false);
    expect(objectFilterSchema.safeParse({ type: "unit", sameControllerAs: "chosen" }).success).toBe(
      false,
    );

    const condition = {
      kind: "countAtLocation" as const,
      atLocationOf: { bound: "unit" },
      filter: { type: "unit" as const, controller: "friendly" as const },
      compare: { op: "eq" as const, value: 1 },
    };
    expect(conditionSchema.parse(condition)).toEqual(condition);
    expect(
      conditionSchema.safeParse({ kind: "countAtLocation", compare: { op: "eq", value: 1 } })
        .success,
    ).toBe(false);
  });
});

describe("issue #309: acceptance cards are registered and Trainer-ready", () => {
  const LOT = [
    "Lacerate",
    "Solari Chief",
    "Tomb-Raider Barbara",
    "Wizened Elder",
    "En Garde",
    "Stare Down",
    "Angle Shot",
    "Jax - Grandmaster At Arms",
    "Pyke - Returned",
  ];

  it("registers every card of the lot", () => {
    for (const name of LOT) {
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });
});

describe("Solari Chief: When you play me, choose an enemy unit. If it is stunned, kill it. Otherwise, stun it.", () => {
  it("stuns a non-stunned enemy and kills an already stunned enemy", () => {
    const game = makeGame(
      {
        p1: { hand: [solariChief.id, solariChief.id] },
        p2: { base: [sergeant.id, sergeant.id] },
      },
      defs,
    );
    const [enemy, bystander] = namedIn(game, "p2", "base", sergeant.id);

    game.play(solariChief.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([enemy!, bystander!].sort());
    game.decide([enemy!]);
    resolveAll(game);
    expect(game.state.cards[enemy!]!.stunned).toBe(true);
    expect(namedIn(game, "p2", "base", sergeant.id)).toHaveLength(2);

    game.play(solariChief.id);
    settle(game);
    expect([...optionsOf(game)].sort()).toEqual([enemy!, bystander!].sort());
    game.decide([enemy!]);
    resolveAll(game);
    expect(namedIn(game, "p2", "trash", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", sergeant.id)).toEqual([bystander!]);
  });

  it("has no legal target without an enemy unit", () => {
    const game = makeGame({ p1: { hand: [solariChief.id] } }, defs);
    game.play(solariChief.id);
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(namedIn(game, "p1", "base", solariChief.id)).toHaveLength(1);
  });

  it("the stunned predicate matches before and after the real stun", () => {
    const game = makeGame({ p1: { hand: [solariChief.id] }, p2: { base: [sergeant.id] } }, defs);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    expect(matchesFilter(game.state, enemy!, { type: "unit", stunned: true }, ctx(game))).toBe(
      false,
    );
    expect(matchesFilter(game.state, enemy!, { type: "unit", stunned: false }, ctx(game))).toBe(
      true,
    );
    game.play(solariChief.id);
    resolveAll(game);
    expect(matchesFilter(game.state, enemy!, { type: "unit", stunned: true }, ctx(game))).toBe(
      true,
    );
    expect(matchesFilter(game.state, enemy!, { type: "unit", stunned: false }, ctx(game))).toBe(
      false,
    );
  });
});

describe("Wizened Elder: While I'm buffed, I have an additional +1 Might.", () => {
  it("reads the buffed predicate and adds +1 Might only while buffed", () => {
    const game = makeGame(
      {
        p1: { hand: [wizened.id, pitRookie.id] },
        p2: { base: [poro.id] },
      },
      defs,
    );
    game.play(wizened.id);
    resolveAll(game);
    const [elder] = namedIn(game, "p1", "base", wizened.id);

    expect(mightOf(game, elder!)).toBe(4);
    expect(
      matchesFilter(
        game.state,
        elder!,
        { type: "unit", buffed: true },
        ctx(game, { source: elder! }),
      ),
    ).toBe(false);
    expect(
      evaluateCondition(
        game.state,
        { kind: "source", filter: { buffed: true } },
        ctx(game, { source: elder! }),
      ),
    ).toBe(false);

    game.play(pitRookie.id);
    resolveAll(game);

    expect(game.state.cards[elder!]!.counters).toEqual({ buff: 1 });
    expect(
      matchesFilter(
        game.state,
        elder!,
        { type: "unit", buffed: true },
        ctx(game, { source: elder! }),
      ),
    ).toBe(true);
    expect(mightOf(game, elder!)).toBe(6);

    game.edit((draft) => {
      delete draft.cards[elder!]!.counters;
    });
    expect(mightOf(game, elder!)).toBe(4);
  });
});

describe("En Garde: Give a friendly unit +1 Might this turn, then +1 more if it is the only unit you control there.", () => {
  it("gives +2 Might to a friendly unit alone at its location", () => {
    const game = makeGame(
      {
        p1: { hand: [enGarde.id], base: [poro.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", poro.id);
    expect(mightOf(game, unit!)).toBe(2);
    game.play(enGarde.id);
    resolveAll(game);
    expect(mightOf(game, unit!)).toBe(4);
  });

  it("gives only +1 Might when another friendly unit is there and the condition turns false", () => {
    const game = makeGame(
      {
        p1: { hand: [enGarde.id], base: [poro.id, sergeant.id] },
        p2: { base: [sunhawk.id] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", poro.id);
    const [other] = namedIn(game, "p1", "base", sergeant.id);
    expect(mightOf(game, unit!)).toBe(2);
    game.play(enGarde.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([unit!, other!].sort());
    game.decide([unit!]);
    resolveAll(game);
    expect(mightOf(game, unit!)).toBe(3);

    const condition = {
      kind: "countAtLocation" as const,
      atLocationOf: { bound: "unit" },
      filter: { type: "unit" as const, controller: "friendly" as const },
      compare: { op: "eq" as const, value: 1 },
    };
    const base = ctx(game, { bindings: { unit: [unit!] } });
    expect(evaluateCondition(game.state, condition, base)).toBe(false);
    game.edit((draft) => {
      playAt(draft, other!, 0);
    });
    expect(evaluateCondition(game.state, condition, base)).toBe(true);
  });
});

function playAt(
  draft: Parameters<Parameters<Game["edit"]>[0]>[0],
  id: CardInstanceId,
  index: 0 | 1,
) {
  for (const side of ["p1", "p2"] as const) {
    draft.players[side].base = draft.players[side].base.filter((card) => card !== id);
  }
  draft.battlefields[index]!.units.push(id);
  draft.battlefields[index]!.controller = draft.cards[id]!.controller;
  draft.cards[draft.battlefields[index]!.card]!.controller = draft.cards[id]!.controller;
}

describe("Stare Down: Choose a friendly unit and a battlefield. Move all enemy units there with less Might than the chosen unit to their base. Gain 1 XP.", () => {
  it("moves only enemy units with less Might than the chosen unit to their base", () => {
    const game = makeGame(
      {
        p1: { hand: [stareDown.id], base: [sergeant.id, poro.id] },
        p2: { base: [poro.id, sergeant.id] },
      },
      defs,
    );
    const [friendly] = namedIn(game, "p1", "base", sergeant.id);
    const [small] = namedIn(game, "p2", "base", poro.id);
    const [equal] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [small!, equal!]);
    const battlefield = game.state.battlefields[0]!.card;

    const friendlyOther = namedIn(game, "p1", "base", poro.id)[0]!;
    game.play(stareDown.id);
    settle(game);
    expect([...optionsOf(game)].sort()).toEqual([friendly!, friendlyOther].sort());
    game.decide([friendly!]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect([...optionsOf(game)]).toContain(battlefield);
    game.decide([battlefield]);
    resolveAll(game);

    expect(namedIn(game, "p2", "base", poro.id)).toEqual([small!]);
    expect(game.state.battlefields[0]!.units).toEqual([equal!]);
    expect(game.state.players.p1.xp).toBe(1);
  });
});

describe("Angle Shot: Choose a unit and an Equipment with the same controller. Attach it to that unit or detach it from that unit. Draw 1.", () => {
  function setup() {
    const game = makeGame(
      {
        p1: {
          hand: [angleShot.id],
          base: [sergeant.id, brutalizer.id, brutalizer.id],
          mainDeck: deck(gust.id),
        },
        p2: { base: [poro.id, brutalizer.id], mainDeck: deck(gust.id) },
      },
      defs,
    );
    const [friendly] = namedIn(game, "p1", "base", sergeant.id);
    const [friendlyGear, otherFriendlyGear] = namedIn(game, "p1", "base", brutalizer.id);
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    const [enemyGear] = namedIn(game, "p2", "base", brutalizer.id);
    return {
      game,
      friendly: friendly!,
      friendlyGear: friendlyGear!,
      otherFriendlyGear: otherFriendlyGear!,
      enemy: enemy!,
      enemyGear: enemyGear!,
    };
  }

  it("mode 0 attaches an Equipment with the same controller and draws 1", () => {
    const { game, friendly, friendlyGear, otherFriendlyGear, enemyGear } = setup();
    expect(matchesFilter(game.state, friendly, { type: "unit", equipped: true }, ctx(game))).toBe(
      false,
    );
    game.play(angleShot.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseMode", seat: "p1" });
    game.decide(["0"]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    game.decide([friendly]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    const options = optionsOf(game);
    expect([...options].sort()).toEqual([friendlyGear, otherFriendlyGear].sort());
    expect(options).not.toContain(enemyGear);
    game.decide([friendlyGear]);
    resolveAll(game);

    expect(game.state.cards[friendlyGear]!.attachedTo).toBe(friendly);
    expect(game.state.cards[friendly]!.attachments).toEqual([friendlyGear]);
    expect(matchesFilter(game.state, friendly, { type: "unit", equipped: true }, ctx(game))).toBe(
      true,
    );
    expect(
      matchesFilter(
        game.state,
        friendlyGear,
        { type: "gear", attached: true, equipped: false },
        ctx(game),
      ),
    ).toBe(false);
    expect(
      matchesFilter(
        game.state,
        friendlyGear,
        { type: "gear", attached: true, sameControllerAs: { bound: "unit" } },
        ctx(game, { bindings: { unit: [friendly] } }),
      ),
    ).toBe(true);
    expect(
      matchesFilter(
        game.state,
        friendlyGear,
        { type: "gear", attachedTo: { bound: "unit" } },
        ctx(game, { bindings: { unit: [friendly] } }),
      ),
    ).toBe(true);
    expect(
      matchesFilter(
        game.state,
        otherFriendlyGear,
        { type: "gear", attachedTo: { bound: "unit" } },
        ctx(game, { bindings: { unit: [friendly] } }),
      ),
    ).toBe(false);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("mode 1 detaches the Equipment from the unit and draws 1", () => {
    const { game, friendly, friendlyGear } = setup();
    game.edit((draft) => {
      draft.cards[friendlyGear]!.attachedTo = friendly;
      draft.cards[friendly]!.attachments = [friendlyGear];
    });
    expect(matchesFilter(game.state, friendly, { type: "unit", equipped: true }, ctx(game))).toBe(
      true,
    );
    game.play(angleShot.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseMode", seat: "p1" });
    game.decide(["1"]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    game.decide([friendly]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect([...optionsOf(game)].sort()).toEqual(
      [
        friendlyGear,
        namedIn(game, "p1", "base", brutalizer.id).find((id) => id !== friendlyGear)!,
      ].sort(),
    );
    game.decide([friendlyGear]);
    resolveAll(game);

    expect(game.state.cards[friendlyGear]!.attachedTo).toBeUndefined();
    expect(game.state.cards[friendly]!.attachments).toBeUndefined();
    expect(matchesFilter(game.state, friendly, { type: "unit", equipped: true }, ctx(game))).toBe(
      false,
    );
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("rejects the play without a unit or a matching Equipment", () => {
    const noEquipment = makeGame(
      {
        p1: { hand: [angleShot.id], base: [sergeant.id], mainDeck: deck(gust.id) },
        p2: { base: [poro.id], mainDeck: deck(gust.id) },
      },
      defs,
    );
    noEquipment.play(angleShot.id);
    expect(noEquipment.state.pendingDecision).toMatchObject({ kind: "chooseMode", seat: "p1" });
    expect(rejectionOf(() => noEquipment.decide(["0"])).code).toBe("no_legal_targets");
    expect(noEquipment.state.players.p1.hand).toHaveLength(1);

    const noUnit = makeGame(
      {
        p1: { hand: [angleShot.id], base: [brutalizer.id], mainDeck: deck(gust.id) },
        p2: { mainDeck: deck(gust.id) },
      },
      defs,
    );
    noUnit.play(angleShot.id);
    expect(noUnit.state.pendingDecision).toMatchObject({ kind: "chooseMode", seat: "p1" });
    expect(rejectionOf(() => noUnit.decide(["0"])).code).toBe("no_legal_targets");
    expect(noUnit.state.players.p1.hand).toHaveLength(1);
  });
});

describe("issue #309: location-relative filters and conditions", () => {
  it("atLocationOf matches the bound object's Location and turns false after a move", () => {
    const game = makeGame({ p1: { base: [poro.id, sergeant.id] } }, defs);
    const [a, b] = [
      namedIn(game, "p1", "base", poro.id)[0]!,
      namedIn(game, "p1", "base", sergeant.id)[0]!,
    ];
    const near = ctx(game, { bindings: { chosen: [a] } });
    expect(
      matchesFilter(game.state, b, { type: "unit", atLocationOf: { bound: "chosen" } }, near),
    ).toBe(true);
    expect(
      matchesFilter(
        game.state,
        a,
        { type: "unit", atLocationOf: { bound: "chosen" }, not: { in: { bound: "chosen" } } },
        near,
      ),
    ).toBe(false);

    game.edit((draft) => {
      moveCard(draft, b, { zone: "battlefield", battlefield: 0, slot: "units" });
    });
    expect(
      matchesFilter(game.state, b, { type: "unit", atLocationOf: { bound: "chosen" } }, near),
    ).toBe(false);

    const condition = {
      kind: "countAtLocation" as const,
      atLocationOf: { bound: "chosen" },
      filter: { type: "unit" as const, controller: "friendly" as const },
      compare: { op: "eq" as const, value: 2 },
    };
    expect(evaluateCondition(game.state, condition, near)).toBe(false);
  });

  it("countAtLocation turns false when a bound object dies or leaves the board", () => {
    const game = makeGame({ p1: { base: [poro.id, sergeant.id] } }, defs);
    const [a, b] = [
      namedIn(game, "p1", "base", poro.id)[0]!,
      namedIn(game, "p1", "base", sergeant.id)[0]!,
    ];
    const condition = {
      kind: "countAtLocation" as const,
      atLocationOf: { bound: "chosen" },
      filter: { type: "unit" as const, controller: "friendly" as const },
      compare: { op: "eq" as const, value: 2 },
    };
    const near = ctx(game, { bindings: { chosen: [a] } });
    expect(evaluateCondition(game.state, condition, near)).toBe(true);
    game.edit((draft) => {
      moveCard(draft, b, { zone: "trash", seat: "p1" });
    });
    expect(evaluateCondition(game.state, condition, near)).toBe(false);
    game.edit((draft) => {
      moveCard(draft, a, { zone: "trash", seat: "p1" });
    });
    expect(evaluateCondition(game.state, condition, near)).toBe(false);
  });

  it("keeps hidden cards in the projection from matching new predicates", () => {
    const game = makeGame(
      {
        p1: { mainDeck: deck(gust.id) },
        p2: { hand: [gust.id, poro.id], mainDeck: deck(gust.id) },
      },
      defs,
    );
    const view = projectState(game.state, "p1");
    const hidden = view.players.p2.hand;
    expect(hidden.length).toBeGreaterThan(0);
    for (const handle of hidden) {
      expect(view.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
      expect(
        matchesFilter(
          view,
          handle,
          {
            zone: "hand",
            stunned: false,
            buffed: false,
            equipped: false,
            sameControllerAs: { bound: "chosen" },
          },
          { ...ctx(game), bindings: { chosen: [game.state.players.p1.mainDeck[0]!] } },
        ),
      ).toBe(false);
    }
    expect(objectsMatching(view, { zone: "hand", controller: "enemy" }, ctx(game))).toEqual([]);
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = makeGame(
        {
          p1: { hand: [enGarde.id], base: [poro.id, sergeant.id] },
          p2: { base: [sunhawk.id] },
        },
        defs,
      );
      const [unit] = namedIn(game, "p1", "base", poro.id);
      game.play(enGarde.id);
      settle(game);
      game.decide([unit!]);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
