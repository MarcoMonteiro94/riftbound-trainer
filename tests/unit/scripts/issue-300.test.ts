import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import {
  HIDDEN_DEF_ID,
  hashState,
  legalIntents,
  projectState,
  type CardDefinition,
  type CardInstanceId,
  type GameState,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { stepSchema } from "@/lib/sim/scripts/schema";
import {
  answer,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  resolveAll,
  settle,
  toBattlefield,
  type Game,
} from "./lot-330/helpers";

const NAMES = [
  "Fate Weaver",
  "Rift Herald",
  "Dazzling Aurora",
  "Keeper's Verdict",
  "Altar of Memories",
  "Reinforce",
  "Wild Claw",
  "Void Rush",
];

const gust = free("Gust");
const incinerate = free("Incinerate");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const dredger = def("Carrion Dredger");
const baccai = def("Baccai Sandspinner");

function drain(game: Game, pick: (decision: NonNullable<GameState["pendingDecision"]>) => unknown) {
  for (let guard = 0; guard < 200; guard += 1) {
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
  throw new Error("The chain did not settle");
}

function lookProbe(to: "top" | "bottom"): {
  def: CardDefinition;
  script: unknown;
} {
  const defId = `look-probe-${to}`;
  return {
    def: {
      id: defId,
      name: `Look Probe ${to}`,
      type: "spell",
      domains: ["fury"],
      energyCost: 0,
      powerCost: [],
      tags: [],
    },
    script: {
      name: `Look Probe ${to}`,
      abilities: [],
      effect: {
        kind: "sequence",
        steps: [
          { kind: "look", amount: 3, bind: "looked" },
          {
            kind: "chooseFromLooked",
            from: { bound: "looked" },
            count: { exact: 2 },
            bind: "chosen",
          },
          { kind: "moveLooked", target: { bound: "chosen" }, to },
        ],
      },
    },
  };
}

describe("E8 (#300): stack and looked-card DSL", () => {
  it("accepts the new steps in the schema and registers the eight cards", () => {
    for (const step of [
      {
        kind: "chooseFromLooked",
        from: { bound: "looked" },
        filter: { type: "spell", cost: { op: "gte", value: 4 } },
        count: { upTo: 1 },
        bind: "chosen",
      },
      { kind: "moveLooked", target: { bound: "chosen" }, to: "hand", reveal: true },
      { kind: "moveLooked", target: { bound: "chosen" }, to: "bottom" },
      {
        kind: "putOnDeck",
        target: { bound: "card" },
        position: "chosen",
        chooser: { ownerOf: { bound: "card" } },
      },
      { kind: "revealUntil", filter: { type: "unit" }, rest: "recycle", bind: "found" },
    ]) {
      expect(stepSchema.safeParse(step).success, JSON.stringify(step)).toBe(true);
    }
    expect(
      stepSchema.safeParse({ kind: "putOnDeck", target: "self", position: "middle" }).success,
    ).toBe(false);
    expect(stepSchema.safeParse({ kind: "moveLooked", target: "self", to: "trash" }).success).toBe(
      true,
    );
    expect(
      stepSchema.safeParse({ kind: "moveLooked", target: "self", to: "graveyard" }).success,
    ).toBe(false);
    for (const name of NAMES) {
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });

  it("chooseFromLooked only offers looked cards and keeps them hidden from the opponent", () => {
    const probe = lookProbe("top");
    const game = makeGame(
      {
        p1: {
          hand: [probe.def.id],
          mainDeck: [gust.id, incinerate.id, poro.id, incinerate.id],
        },
        p2: { mainDeck: [gust.id, gust.id, gust.id] },
      },
      defsOf(probe.def, gust, incinerate, poro),
      [probe.script],
    );
    game.play(probe.def.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      seat: "p1",
      params: { min: 2, max: 2 },
    });
    const options = optionsOf(game);
    const looked = game.state.players.p1.mainDeck.slice(0, 3);
    expect([...options].sort()).toEqual([...looked].sort());

    // The opponent does not see the looked cards (still handles with hidden defs),
    // and the pending options are hidden from the opponent's projection.
    const opponent = projectState(game.state, "p2");
    for (const id of looked) {
      expect(opponent.cards[id]).toBeUndefined();
    }
    for (const handle of opponent.players.p1.mainDeck) {
      expect(opponent.cards[handle]?.defId).toBe(HIDDEN_DEF_ID);
    }
    expect(opponent.pendingDecision?.options.every((option) => option === null)).toBe(true);
    const own = projectState(game.state, "p1");
    for (const id of looked) expect(own.cards[id]?.defId).not.toBe(HIDDEN_DEF_ID);
  });

  it("moveLooked to the top/bottom asks the owner for the order (417.5.a)", () => {
    const probe = lookProbe("bottom");
    const defs = defsOf(probe.def, gust, incinerate, poro);
    const game = makeGame(
      {
        p1: {
          hand: [probe.def.id],
          mainDeck: [gust.id, incinerate.id, poro.id, incinerate.id, incinerate.id],
        },
        p2: { mainDeck: [gust.id] },
      },
      defs,
      [probe.script],
    );
    const [first, second, third] = game.state.players.p1.mainDeck.slice(0, 3) as [
      CardInstanceId,
      CardInstanceId,
      CardInstanceId,
    ];
    game.play(probe.def.id);
    settle(game);
    game.decide([first, second]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "orderItems", seat: "p1" });
    expect([...(game.state.pendingDecision!.options as string[])].sort()).toEqual(
      [first, second].sort(),
    );
    game.decide([second, first]);
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    const order = game.state.players.p1.mainDeck.map((id) => game.state.cards[id]!.defId);
    expect(order).toEqual([poro.id, incinerate.id, incinerate.id, incinerate.id, gust.id]);
    expect(game.state.cards[third]).toBeDefined();

    const top = lookProbe("top");
    const topGame = makeGame(
      {
        p1: {
          hand: [top.def.id],
          mainDeck: [gust.id, incinerate.id, poro.id, incinerate.id, incinerate.id],
        },
        p2: { mainDeck: [gust.id] },
      },
      defsOf(top.def, gust, incinerate, poro),
      [top.script],
    );
    const [a, b] = topGame.state.players.p1.mainDeck.slice(0, 2) as [
      CardInstanceId,
      CardInstanceId,
    ];
    topGame.play(top.def.id);
    settle(topGame);
    topGame.decide([a, b]);
    topGame.decide([b, a]);
    settle(topGame);
    expect(
      topGame.state.players.p1.mainDeck.slice(0, 2).map((id) => topGame.state.cards[id]!.defId),
    ).toEqual([incinerate.id, gust.id]);
  });
});

describe("E8 (#300): acceptance cards", () => {
  it("Fate Weaver: reveals and draws a spell of cost 4+ among the looked cards, recycles the rest", () => {
    const fate = free("Fate Weaver");
    const high = def("Clairvoyance");
    const low = free("Gust");
    const defs = defsOf(fate, high, low, poro);
    const build = () => {
      const game = makeGame(
        {
          p1: {
            hand: [fate.id],
            mainDeck: [high.id, low.id, poro.id, high.id, low.id, low.id],
          },
          p2: { mainDeck: [low.id, low.id, low.id] },
        },
        defs,
      );
      const looked = game.state.players.p1.mainDeck.slice(0, 4);
      const [spellA, spellB] = looked.filter((id) => game.state.cards[id]!.defId === high.id);
      return { game, looked, spellA: spellA!, spellB: spellB! };
    };
    const { game, spellA } = build();
    game.play(fate.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      seat: "p1",
      params: { min: 0, max: 1 },
    });
    const options = optionsOf(game);
    expect(options).toHaveLength(2);
    for (const id of options) expect(game.state.cards[id]!.defId).toBe(high.id);
    answer(game, [spellA]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "orderItems", seat: "p1" });
    const rest = game.state.pendingDecision!.options as string[];
    expect(rest).toHaveLength(3);
    const order = [rest[2]!, rest[1]!, rest[0]!];
    game.decide(order);
    settle(game);

    expect(namedIn(game, "p1", "hand", high.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", high.id)[0]).not.toBe(spellA);
    expect(namedIn(game, "p1", "hand", low.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(0);
    // The rest went to the bottom in the chosen order, below the two untouched deck cards.
    const deck = game.state.players.p1.mainDeck.map((id) => game.state.cards[id]!.defId);
    expect(deck).toEqual([low.id, low.id, high.id, poro.id, low.id]);
    // Opponent cannot see the drawn card in hand.
    const opponent = projectState(game.state, "p2");
    for (const id of game.state.players.p1.hand) expect(opponent.cards[id]).toBeUndefined();

    // Deterministic: same seed and same answers give the same state hash.
    const run = () => {
      const { game: again, spellA: pick } = build();
      again.play(fate.id);
      settle(again);
      answer(again, [pick]);
      const restIds = again.state.pendingDecision!.options as string[];
      again.decide([restIds[2]!, restIds[1]!, restIds[0]!]);
      settle(again);
      return hashState(again.state);
    };
    expect(run()).toBe(run());
  });

  it("Rift Herald: moving draws a looked unit and recycles the rest; Deathknell ignores Energy but pays Power", () => {
    const herald = def("Rift Herald");
    const defs = defsOf(herald, gust, incinerate, poro, sergeant);
    const game = makeGame(
      {
        p1: {
          hand: [herald.id],
          base: [herald.id],
          mainDeck: [gust.id, poro.id, gust.id, incinerate.id],
        },
        p2: { mainDeck: [gust.id, gust.id] },
      },
      defs,
    );
    const [baseHerald] = namedIn(game, "p1", "base", herald.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [baseHerald!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect(optionsOf(game).map((id) => game.state.cards[id]!.defId)).toEqual([poro.id]);
    game.decide([...optionsOf(game)]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "orderItems", seat: "p1" });
    game.decide([...(game.state.pendingDecision!.options as string[])]);
    settle(game);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", sergeant.id)).toHaveLength(0);

    // Deathknell from a real kill: play the hand Herald ignoring its 8 Energy, still paying 1 Power.
    const kill: CardDefinition = {
      id: "kill-probe",
      name: "Kill Probe",
      type: "spell",
      domains: ["fury"],
      energyCost: 0,
      powerCost: [],
      tags: [],
    };
    const killScript = {
      name: "Kill Probe",
      abilities: [],
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly" },
            count: { exact: 1 },
            bind: "target",
          },
          { kind: "kill", target: { bound: "target" } },
        ],
      },
    };
    const death = makeGame(
      {
        p1: { base: [herald.id], hand: [kill.id, herald.id], mainDeck: [gust.id] },
        p2: { mainDeck: [gust.id] },
      },
      defsOf(herald, kill, gust, poro, sergeant),
      [killScript],
    );
    death.edit((draft) => {
      draft.runePools.p1.energy = 3;
      draft.runePools.p1.power.order = 1;
    });
    const [killId, handHerald] = death.state.players.p1.hand as [CardInstanceId, CardInstanceId];
    death.play(kill.id, { seat: "p1" });
    settle(death);
    drain(death, (decision) => {
      if (decision.kind === "chooseObjects") return [optionsOf(death)[0]!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(death, "p1", "base", herald.id)).toHaveLength(1);
    expect(death.state.players.p1.hand).not.toContain(handHerald);
    expect(death.state.runePools.p1.energy).toBe(3);
    expect(death.state.runePools.p1.power.order).toBe(0);
    void killId;
  });

  it("Dazzling Aurora: at end of turn reveals until a unit, plays it ignoring its cost and recycles the rest", () => {
    const aurora = free("Dazzling Aurora");
    const defs = defsOf(aurora, gust, incinerate, poro, sergeant);
    const game = makeGame(
      {
        p1: {
          base: [aurora.id],
          mainDeck: [gust.id, incinerate.id, poro.id, sergeant.id, sergeant.id],
        },
        p2: { mainDeck: [gust.id, gust.id] },
      },
      defs,
    );
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "orderItems", seat: "p1" });
    const rest = game.state.pendingDecision!.options as string[];
    expect(rest).toHaveLength(2);
    game.decide([...rest]);
    settle(game);
    drain(game, (decision) => {
      if (decision.kind === "orderItems") return [...(decision.options as string[])];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
    expect(game.state.runePools.p1.energy).toBe(0);
    const deck = game.state.players.p1.mainDeck.map((id) => game.state.cards[id]!.defId);
    expect(deck).toEqual([sergeant.id, sergeant.id, gust.id, incinerate.id]);
  });

  it("Keeper's Verdict: the owner chooses top or bottom and the enemy unit leaves the battlefield", () => {
    const verdict = free("Keeper's Verdict");
    const defs = defsOf(verdict, sergeant, gust);
    const game = makeGame(
      {
        p1: { hand: [verdict.id], mainDeck: [gust.id] },
        p2: { base: [sergeant.id], mainDeck: [gust.id, gust.id] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p2", "base", sergeant.id);
    toBattlefield(game, unit!, 0);
    game.edit((draft) => {
      const placed = draft.cards[unit!]!;
      placed.controller = "p2";
      draft.battlefields[0]!.controller = "p2";
    });
    game.play(verdict.id);
    settle(game);
    // The target choice (one enemy unit at a battlefield) is auto-answered.
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseTopOrBottom",
      seat: "p2",
    });
    const offers = legalIntents(game.state, "p2", game.defs).filter(
      (intent) => intent.type === "decide",
    );
    expect(offers.map((intent) => (intent as { answer: unknown }).answer).sort()).toEqual([
      "Bottom",
      "Top",
    ]);
    game.decide("Bottom");
    settle(game);
    expect(game.state.battlefields[0]!.units).toHaveLength(0);
    const deck = namedIn(game, "p2", "mainDeck", sergeant.id);
    expect(deck).toHaveLength(1);
    expect(deck[0]).not.toBe(unit);
  });

  it("Altar of Memories: may exhaust to draw 1 and put a card from hand on top or bottom", () => {
    const altar = free("Altar of Memories");
    const kill: CardDefinition = {
      id: "kill-altar-probe",
      name: "Kill Altar Probe",
      type: "spell",
      domains: ["fury"],
      energyCost: 0,
      powerCost: [],
      tags: [],
    };
    const killScript = {
      name: "Kill Altar Probe",
      abilities: [],
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly" },
            count: { exact: 1 },
            bind: "target",
          },
          { kind: "kill", target: { bound: "target" } },
        ],
      },
    };
    const defs = defsOf(altar, kill, sergeant, gust, incinerate);
    const game = makeGame(
      {
        p1: {
          base: [altar.id, sergeant.id],
          hand: [kill.id],
          mainDeck: [gust.id, incinerate.id],
        },
        p2: { mainDeck: [gust.id] },
      },
      defs,
      [killScript],
    );
    game.play(kill.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    game.decide(true);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseTopOrBottom", seat: "p1" });
    game.decide("Top");
    settle(game);
    expect(game.state.cards[namedIn(game, "p1", "base", altar.id)[0]!]!.exhausted).toBe(true);
    expect(namedIn(game, "p1", "mainDeck", gust.id)).toHaveLength(1);
    expect(game.state.cards[game.state.players.p1.mainDeck[0]!]!.defId).toBe(gust.id);
    expect(game.state.players.p1.hand).toHaveLength(0);
  });

  it("Reinforce: banishes a looked unit and plays it reduced by 5 Energy, recycling the rest", () => {
    const reinforce = def("Reinforce");
    const defs = defsOf(reinforce, gust, poro, baccai);
    const game = makeGame(
      {
        p1: {
          hand: [reinforce.id],
          mainDeck: [gust.id, poro.id, baccai.id, gust.id, gust.id],
        },
        p2: { mainDeck: [gust.id] },
      },
      defs,
    );
    game.edit((draft) => void (draft.runePools.p1.energy = 6));
    game.play(reinforce.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const options = optionsOf(game);
    expect(options.map((id) => game.state.cards[id]!.defId).sort()).toEqual(
      [poro.id, baccai.id].sort(),
    );
    const chosen = options.find((id) => game.state.cards[id]!.defId === baccai.id)!;
    game.decide([chosen]);
    drain(game, (decision) => {
      if (decision.kind === "orderItems") return [...(decision.options as string[])];
      if (decision.kind === "chooseObjects") return [optionsOf(game)[0]!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", baccai.id)).toHaveLength(1);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(namedIn(game, "p1", "banishment", baccai.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(0);
    const deck = game.state.players.p1.mainDeck.map((id) => game.state.cards[id]!.defId);
    expect(deck).toHaveLength(4);
    expect(deck.filter((id) => id === gust.id)).toHaveLength(3);
    expect(deck).toContain(poro.id);
  });

  it("Wild Claw: plays a looked unit or gear reduced by 5 and may empower it", () => {
    const claw = free("Wild Claw");
    const defs = defsOf(claw, gust, poro, baccai);
    const game = makeGame(
      {
        p1: {
          hand: [claw.id],
          mainDeck: [gust.id, poro.id, baccai.id, gust.id, gust.id],
        },
        p2: { mainDeck: [gust.id] },
      },
      defs,
    );
    game.edit((draft) => void (draft.runePools.p1.energy = 1));
    game.play(claw.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const chosen = optionsOf(game).find((id) => game.state.cards[id]!.defId === baccai.id)!;
    game.decide([chosen]);
    drain(game, (decision) => {
      if (decision.kind === "orderItems") return [...(decision.options as string[])];
      if (decision.kind === "yesNo") return true;
      if (decision.kind === "chooseObjects") return [optionsOf(game)[0]!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    const placed = namedIn(game, "p1", "base", baccai.id);
    expect(placed).toHaveLength(1);
    expect(game.state.cards[placed[0]!]!.empowered).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("Void Rush: plays one revealed card reduced by 2 and draws the other", () => {
    const voidRush = free("Void Rush");
    const defs = defsOf(voidRush, gust, poro, dredger);
    const game = makeGame(
      {
        p1: {
          hand: [voidRush.id],
          mainDeck: [poro.id, dredger.id, gust.id],
        },
        p2: { mainDeck: [gust.id] },
      },
      defs,
    );
    const [top, second] = game.state.players.p1.mainDeck.slice(0, 2) as [
      CardInstanceId,
      CardInstanceId,
    ];
    game.edit((draft) => void (draft.runePools.p1.energy = 0));
    game.play(voidRush.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    game.decide(true);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([top, second].sort());
    game.decide([top]);
    settle(game);
    drain(game, (decision) => {
      if (decision.kind === "chooseObjects") return [optionsOf(game)[0]!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", dredger.id)).toHaveLength(1);
    expect(game.state.runePools.p1.energy).toBe(0);

    // Declining the play draws both revealed cards.
    const decline = makeGame(
      {
        p1: { hand: [voidRush.id], mainDeck: [poro.id, dredger.id, gust.id] },
        p2: { mainDeck: [gust.id] },
      },
      defs,
    );
    decline.play(voidRush.id);
    settle(decline);
    decline.decide(false);
    settle(decline);
    expect(namedIn(decline, "p1", "hand", poro.id)).toHaveLength(1);
    expect(namedIn(decline, "p1", "hand", dredger.id)).toHaveLength(1);
  });

  it("revealUntil can shuffle the rest back into the deck deterministically", () => {
    const probe: CardDefinition = {
      id: "reveal-until-probe",
      name: "Reveal Until Probe",
      type: "spell",
      domains: ["fury"],
      energyCost: 0,
      powerCost: [],
      tags: [],
    };
    const script = {
      name: "Reveal Until Probe",
      abilities: [],
      effect: { kind: "revealUntil", filter: { type: "unit" }, rest: "shuffle", bind: "found" },
    };
    const defs = defsOf(probe, gust, incinerate, poro, sergeant);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [probe.id],
            mainDeck: [gust.id, incinerate.id, poro.id, sergeant.id, gust.id, incinerate.id],
          },
          p2: { mainDeck: [gust.id] },
        },
        defs,
        [script],
      );
      game.play(probe.id);
      resolveAll(game);
      return game.state;
    };
    const first = run();
    const second = run();
    expect(hashState(first)).toBe(hashState(second));
    expect(first.players.p1.mainDeck).toHaveLength(6);
    expect(first.players.p1.mainDeck.some((id) => first.cards[id]!.defId === poro.id)).toBe(true);
  });
});
