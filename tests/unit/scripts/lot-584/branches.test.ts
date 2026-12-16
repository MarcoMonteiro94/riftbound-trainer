import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, keywordsOf, type CardInstanceId } from "@/lib/sim/engine";
import {
  attack,
  conquerWith,
  defsOf,
  dummy,
  free,
  makeGame553,
  namedIn,
  placeAt,
  setPool,
  settlePlay,
} from "./helpers";

type Game = ReturnType<typeof makeGame553>;
const providers = DEFAULT_RULES.effectProviders;
const mightNow = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);
const shieldNow = (game: Game, id: CardInstanceId) => {
  const value = keywordsOf(game.state, game.defs, id, providers).find(
    (k) => k.id === "shield",
  )?.value;
  return typeof value === "number" ? value : 0;
};

/** Answers every decision with its first option (damage assignments: everything on the first target). */
const settleCombat = (game: Game, watch?: (game: Game) => void) => {
  for (let guard = 0; guard < 60; guard++) {
    watch?.(game);
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "assignCombatDamage") {
        const [option] = decision.options as unknown as {
          total: number;
          targets: { id: string; lethalRemaining?: number }[];
        }[];
        let left = option!.total;
        const answer: Record<string, number> = {};
        option!.targets.forEach((target, index, all) => {
          const amount =
            index === all.length - 1 ? left : Math.min(left, target.lethalRemaining ?? left);
          answer[target.id] = amount;
          left -= amount;
        });
        game.decide(answer);
      } else if (decision.kind === "yesNo") game.decide(true);
      else game.decide([(decision.options as readonly string[])[0]!]);
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    const focus = game.state.showdown?.focus ?? null;
    if (focus === null) return;
    game.apply({ type: "passFocus", seat: focus });
  }
  throw new Error("The combat did not settle");
};

describe("Demacian Standard: when one or more friendly units attack here, give one of them +2 Might this turn.", () => {
  const stage = (standardField: 0 | 1) => {
    const standard = free("Demacian Standard");
    const attacker = dummy("standard-attacker", 3);
    const foe = dummy("standard-foe", 9);
    const game = makeGame553(
      { p1: { hand: [standard.id], base: [attacker.id] }, p2: { base: [foe.id] } },
      defsOf(standard, attacker, foe),
    );
    const [attackerId] = namedIn(game, "p1", "base", attacker.id);
    const [foeId] = namedIn(game, "p2", "base", foe.id);
    // Gear is played where the player controls the battlefield: a friendly unit holds it first.
    placeAt(game, standardField, "p1", [attackerId!]);
    game.play(standard.id, {
      location: { kind: "battlefield", id: game.state.battlefields[standardField]!.card },
    });
    settlePlay(game);
    game.edit((draft) => {
      draft.battlefields[standardField]!.units = [];
      draft.players.p1.base.push(attackerId!);
      draft.battlefields[0]!.units = [];
    });
    placeAt(game, 0, "p2", [foeId!]);
    return { game, attackerId: attackerId!, foeId: foeId! };
  };

  it("gives the attacking unit +2 Might this turn", () => {
    const { game, attackerId } = stage(0);
    expect(game.state.battlefields[0]!.gear).toHaveLength(1);
    const before = mightNow(game, attackerId);
    let peak = before;
    attack(game, [attackerId], 0);
    settleCombat(game, (g) => {
      if (g.state.cards[attackerId]) peak = Math.max(peak, mightNow(g, attackerId));
    });
    expect(peak).toBe(before + 2);
  });

  it("gives nothing when the attack is at another battlefield than the Standard", () => {
    const { game, attackerId } = stage(1);
    const before = mightNow(game, attackerId);
    let peak = before;
    attack(game, [attackerId], 0);
    settleCombat(game, (g) => {
      if (g.state.cards[attackerId]) peak = Math.max(peak, mightNow(g, attackerId));
    });
    expect(peak).toBe(before);
  });
});

describe("Pillaged Armory: when you conquer here, [Buff] a friendly unit.", () => {
  it("buffs a friendly unit when its battlefield is conquered", () => {
    const armory = free("Pillaged Armory");
    const hero = dummy("armory-hero", 3);
    const other = dummy("armory-other", 2);
    const game = makeGame553(
      { p1: { hand: [armory.id], base: [hero.id, other.id] } },
      defsOf(armory, hero, other),
    );
    const [heroId] = namedIn(game, "p1", "base", hero.id);
    const [otherId] = namedIn(game, "p1", "base", other.id);
    placeAt(game, 0, "p1", [heroId!]);
    game.play(armory.id, {
      location: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    settlePlay(game, { objects: () => [heroId!] });
    // The play trigger buffed the hero once; the conquer must add a second buff.
    expect(game.state.cards[heroId!]!.counters?.buff).toBe(1);
    game.edit((draft) => {
      draft.battlefields[0]!.units = [];
      draft.players.p1.base.push(heroId!);
      draft.battlefields[0]!.controller = null;
    });
    expect(game.state.battlefields[0]!.gear).toHaveLength(1);
    conquerWith(game, [heroId!], 0);
    expect(game.state.cards[otherId!]!.counters?.buff ?? 0).toBe(0);
    settlePlay(game, { objects: () => [otherId!] });
    expect(game.state.cards[otherId!]!.counters?.buff).toBe(1);
  });
});

describe("Graves - Blasting Through: I don't deal combat damage.", () => {
  it("deals only the trigger damage when attacking: no combat damage on top of it", () => {
    const graves = free("Graves - Blasting Through");
    const foe = dummy("graves-wall", 30);
    const game = makeGame553(
      { p1: { base: [graves.id] }, p2: { base: [foe.id] } },
      defsOf(graves, foe),
    );
    const [gravesId] = namedIn(game, "p1", "base", graves.id);
    const [foeId] = namedIn(game, "p2", "base", foe.id);
    placeAt(game, 0, "p2", [foeId!]);
    const might = mightNow(game, gravesId!);
    attack(game, [gravesId!], 0);
    let peak = 0;
    settleCombat(game, (g) => {
      if (g.state.cards[foeId!]) peak = Math.max(peak, g.state.cards[foeId!]!.damage);
    });
    expect(peak).toBe(might);
  });

  it("deals only the trigger damage when defending", () => {
    const graves = free("Graves - Blasting Through");
    const foe = dummy("graves-raider", 30);
    const game = makeGame553(
      { p1: { base: [graves.id] }, p2: { base: [foe.id] } },
      defsOf(graves, foe),
    );
    const [gravesId] = namedIn(game, "p1", "base", graves.id);
    const [foeId] = namedIn(game, "p2", "base", foe.id);
    placeAt(game, 0, "p1", [gravesId!]);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    const might = mightNow(game, gravesId!);
    game.apply({
      type: "standardMove",
      seat: "p2",
      unitIds: [foeId!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    let peak = 0;
    settleCombat(game, (g) => {
      if (g.state.cards[foeId!]) peak = Math.max(peak, g.state.cards[foeId!]!.damage);
    });
    expect(peak).toBe(might);
  });
});

describe("K'Sante - Dauntless: [Shield]. When I attack or defend, double the [Shield] of a unit you control here this turn.", () => {
  it("doubles its own Shield when it attacks", () => {
    const ksante = free("K'Sante - Dauntless");
    const foe = dummy("ksante-foe", 1);
    const game = makeGame553(
      { p1: { base: [ksante.id] }, p2: { base: [foe.id] } },
      defsOf(ksante, foe),
    );
    const [id] = namedIn(game, "p1", "base", ksante.id);
    const [foeId] = namedIn(game, "p2", "base", foe.id);
    placeAt(game, 0, "p2", [foeId!]);
    const before = shieldNow(game, id!);
    expect(before).toBeGreaterThan(0);
    let peak = before;
    attack(game, [id!], 0);
    settleCombat(game, (g) => {
      if (g.state.cards[id!]) peak = Math.max(peak, shieldNow(g, id!));
    });
    expect(peak).toBe(before * 2);
  });

  it("doubles the Shield of a friendly unit here when it defends", () => {
    const ksante = free("K'Sante - Dauntless");
    const foe = dummy("ksante-raider", 1);
    const game = makeGame553(
      { p1: { base: [ksante.id] }, p2: { base: [foe.id] } },
      defsOf(ksante, foe),
    );
    const [id] = namedIn(game, "p1", "base", ksante.id);
    const [foeId] = namedIn(game, "p2", "base", foe.id);
    placeAt(game, 0, "p1", [id!]);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    const before = shieldNow(game, id!);
    game.apply({
      type: "standardMove",
      seat: "p2",
      unitIds: [foeId!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    let peak = before;
    settleCombat(game, (g) => {
      if (g.state.cards[id!]) peak = Math.max(peak, shieldNow(g, id!));
    });
    expect(peak).toBe(before * 2);
  });
});

describe("Riven - Broken Blade: when I become exhausted, choose one that hasn't been chosen this turn.", () => {
  const stage = () => {
    const riven = free("Riven - Broken Blade");
    const foe = dummy("riven-foe", 4);
    const game = makeGame553(
      { p1: { base: [riven.id] }, p2: { base: [foe.id] } },
      defsOf(riven, foe),
    );
    const [rivenId] = namedIn(game, "p1", "base", riven.id);
    const [foeId] = namedIn(game, "p2", "base", foe.id);
    return { game, rivenId: rivenId!, foeId: foeId! };
  };
  /** Moving exhausts the unit: the trigger then asks for its mode. */
  const exhaustByMoving = (game: Game, rivenId: CardInstanceId, index: 0 | 1, mode: string) => {
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [rivenId],
      destination: { kind: "battlefield", id: game.state.battlefields[index]!.card },
    });
    settlePlay(game, { mode, objects: (options) => [options[0]!] });
  };

  it("mode 1: buffs itself", () => {
    const { game, rivenId } = stage();
    exhaustByMoving(game, rivenId, 0, "0");
    expect(game.state.cards[rivenId]!.counters?.buff).toBe(1);
  });

  it("mode 2: spends its buff to stun an enemy unit", () => {
    const { game, rivenId, foeId } = stage();
    game.edit((draft) => {
      draft.cards[rivenId]!.counters = { ...draft.cards[rivenId]!.counters, buff: 1 };
    });
    exhaustByMoving(game, rivenId, 0, "1");
    expect(game.state.cards[foeId]!.stunned).toBe(true);
    expect(game.state.cards[rivenId]!.counters?.buff ?? 0).toBe(0);
  });

  it("mode 2 does nothing without a buff to spend", () => {
    const { game, rivenId, foeId } = stage();
    exhaustByMoving(game, rivenId, 0, "1");
    expect(game.state.cards[foeId]!.stunned).toBeFalsy();
  });

  it("mode 3: spends its buff to ready itself", () => {
    const { game, rivenId } = stage();
    game.edit((draft) => {
      draft.cards[rivenId]!.counters = { ...draft.cards[rivenId]!.counters, buff: 1 };
    });
    exhaustByMoving(game, rivenId, 0, "2");
    expect(game.state.cards[rivenId]!.exhausted).toBe(false);
    expect(game.state.cards[rivenId]!.counters?.buff ?? 0).toBe(0);
  });

  it("cannot choose the same mode twice in one turn", () => {
    const { game, rivenId } = stage();
    game.edit((draft) => {
      draft.cards[rivenId]!.counters = { ...draft.cards[rivenId]!.counters, buff: 1 };
    });
    exhaustByMoving(game, rivenId, 0, "2");
    expect(game.state.cards[rivenId]!.exhausted).toBe(false);
    for (let guard = 0; guard < 10 && game.state.showdown !== null; guard++) {
      if (game.state.pendingDecision !== null)
        game.decide([(game.state.pendingDecision.options as string[])[0]!]);
      else if (game.state.chain.items.length > 0) game.passBoth();
      else game.apply({ type: "passFocus", seat: game.state.showdown.focus ?? "p1" });
    }
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [rivenId],
      destination: { kind: "base", seat: "p1" },
    });
    const decision = game.state.pendingDecision!;
    expect(decision.kind).toBe("chooseMode");
    expect(decision.options as readonly string[]).not.toContain("2");
    expect((decision.options as readonly string[]).length).toBe(2);
  });
});

describe("Runeblade Anvil: banish the top card when played and when it leaves the board; you may play it until your next Ending Phase.", () => {
  const stage = () => {
    const anvil = free("Runeblade Anvil");
    const top = dummy("anvil-top", 1);
    const next = dummy("anvil-next", 2);
    const below = dummy("anvil-below", 3);
    const game = makeGame553(
      { p1: { hand: [anvil.id], mainDeck: [top.id, next.id, below.id] } },
      defsOf(anvil, top, next, below),
    );
    game.play(anvil.id);
    settlePlay(game);
    return { game, anvil, top, next, below };
  };

  it("banishes the top card of the Main Deck when played", () => {
    const { game, top, next } = stage();
    expect(namedIn(game, "p1", "banishment", top.id)).toHaveLength(1);
    expect(game.state.players.p1.mainDeck).toHaveLength(2);
    expect(namedIn(game, "p1", "mainDeck", next.id)).toHaveLength(1);
  });

  it("lets the banished card be played from the Banishment", () => {
    const { game, top } = stage();
    const [cardId] = namedIn(game, "p1", "banishment", top.id);
    game.apply({ type: "playCard", seat: "p1", cardId: cardId! });
    settlePlay(game);
    expect(namedIn(game, "p1", "base", top.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "banishment", top.id)).toHaveLength(0);
  });

  it("banishes another top card when it leaves the board, via its Kill ability", () => {
    const { game, anvil, next } = stage();
    const [anvilId] = namedIn(game, "p1", "base", anvil.id);
    const abilityId = game.defs[anvil.id]!.abilities!.find((a) => a.id === "killSelf")!.id;
    setPool(game, 2, { fury: 1 });
    game.apply({ type: "activateAbility", seat: "p1", sourceId: anvilId!, abilityId });
    settlePlay(game);
    expect(namedIn(game, "p1", "trash", anvil.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "banishment", next.id)).toHaveLength(1);
  });

  it("cannot play the banished card out of turn", () => {
    const { game, top } = stage();
    const [cardId] = namedIn(game, "p1", "banishment", top.id);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    expect(() => game.apply({ type: "playCard", seat: "p1", cardId: cardId! })).toThrow();
  });
});
