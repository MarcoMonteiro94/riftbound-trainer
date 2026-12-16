import { describe, expect, it } from "vitest";
import {
  activatedAbilitiesOf,
  DEFAULT_RULES,
  getMight,
  keywordsOf,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { killGearSpell, killSpell } from "../lot-573/helpers";
import { spellDef } from "../lot-351/helpers";
import {
  defsOf,
  dummy,
  free,
  makeGame553,
  namedIn,
  placeAt,
  rune,
  setPool,
  settlePlay,
} from "./helpers";

type Game = ReturnType<typeof makeGame553>;
const providers = DEFAULT_RULES.effectProviders;
const mightNow = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);
const keywordValue = (game: Game, id: CardInstanceId, keyword: string) =>
  keywordsOf(game.state, game.defs, id, providers).find((k) => k.id === keyword)?.value;
const activate = (game: Game, sourceId: CardInstanceId, abilityId: string, seat = "p1" as const) =>
  game.apply({ type: "activateAbility", seat, sourceId, abilityId });

describe("Ahri - Confident: [Disarm]. When you reduce the Might of an enemy unit here by 1 or more, give me +1 Might this turn.", () => {
  const shrink = spellDef("ahri-shrink", {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "foe",
      },
      { kind: "giveMight", target: { bound: "foe" }, amount: -2, duration: "thisTurn" },
    ],
  });
  const stage = (enemyField: 0 | 1) => {
    const ahri = free("Ahri - Confident");
    const foe = dummy("ahri-foe", 5);
    const game = makeGame553(
      { p1: { hand: [shrink.id], base: [ahri.id] }, p2: { base: [foe.id] } },
      defsOf(ahri, foe, shrink),
    );
    const [ahriId] = namedIn(game, "p1", "base", ahri.id);
    const [foeId] = namedIn(game, "p2", "base", foe.id);
    placeAt(game, 0, "p1", [ahriId!]);
    placeAt(game, enemyField, "p2", [foeId!]);
    const before = mightNow(game, ahriId!);
    game.play(shrink.id);
    settlePlay(game, { objects: () => [foeId!] });
    return { game, ahriId: ahriId!, foeId: foeId!, before };
  };

  it("has Disarm", () => {
    const { game, ahriId } = stage(0);
    expect(keywordValue(game, ahriId, "disarm")).toBeDefined();
  });

  it("gains +1 Might when an enemy unit at its battlefield loses Might", () => {
    const { game, ahriId, foeId } = stage(0);
    expect(mightNow(game, foeId)).toBe(3);
    expect(mightNow(game, ahriId)).toBe(game.defs[game.state.cards[ahriId]!.defId]!.might! + 1);
  });

  it("gains nothing when the enemy unit is at another battlefield", () => {
    const { game, ahriId, before } = stage(1);
    expect(mightNow(game, ahriId)).toBe(before);
  });
});

describe("Battle Preparations: [Reaction]. [Show Off] a gear. Give a unit +2 Might this turn. If you showed off, ready up to 2 runes.", () => {
  const stage = () => {
    const spell = free("Battle Preparations");
    const gear = free("Runeblade Anvil");
    const unit = dummy("prep-unit", 2);
    const game = makeGame553(
      {
        p1: {
          hand: [spell.id],
          base: [gear.id, unit.id],
          exhaustedRunes: [rune.id, rune.id, rune.id],
        },
      },
      defsOf(spell, gear, unit, rune),
    );
    const [unitId] = namedIn(game, "p1", "base", unit.id);
    const runes = game.state.players.p1.base.filter(
      (id) => game.state.cards[id]?.defId === rune.id,
    );
    return { game, spell, gear, unitId: unitId!, runes };
  };
  const answerFor =
    (game: Game, unitId: CardInstanceId, gearId: string) => (options: readonly string[]) => {
      if (options.includes(gearId)) return [gearId];
      if (options.includes(unitId)) return [unitId];
      return [...options].slice(0, 2);
    };

  it("gives +2 Might and readies up to 2 runes when a gear is shown off", () => {
    const { game, spell, gear, unitId, runes } = stage();
    const [gearId] = namedIn(game, "p1", "base", gear.id);
    game.play(spell.id);
    settlePlay(game, { yes: true, objects: answerFor(game, unitId, gearId!) });
    expect(mightNow(game, unitId)).toBe(4);
    const ready = runes.filter((id) => !game.state.cards[id]!.exhausted);
    expect(ready).toHaveLength(2);
  });

  it("still gives +2 Might but readies no rune when nothing is shown off", () => {
    const { game, spell, gear, unitId, runes } = stage();
    const [gearId] = namedIn(game, "p1", "base", gear.id);
    game.play(spell.id);
    settlePlay(game, { yes: false, objects: answerFor(game, unitId, gearId!) });
    expect(mightNow(game, unitId)).toBe(4);
    expect(runes.every((id) => game.state.cards[id]!.exhausted)).toBe(true);
  });
});

describe("Forbidden Technique: Ready a unit. When you play a card with Energy cost 7 or more, you may play this from your trash for [1][fury][fury]. Then banish this.", () => {
  it("readies the chosen unit", () => {
    const spell = free("Forbidden Technique");
    const unit = dummy("technique-unit", 2);
    const game = makeGame553({ p1: { hand: [spell.id], base: [unit.id] } }, defsOf(spell, unit));
    const [unitId] = namedIn(game, "p1", "base", unit.id);
    game.edit((draft) => {
      draft.cards[unitId!]!.exhausted = true;
    });
    game.play(spell.id);
    settlePlay(game, { objects: () => [unitId!] });
    expect(game.state.cards[unitId!]!.exhausted).toBe(false);
  });

  const fromTrash = (accept: boolean, energyCost: number) => {
    const spell = free("Forbidden Technique");
    const unit = dummy("technique-target", 2);
    const big = { ...dummy("technique-big", 1), energyCost };
    const game = makeGame553({ p1: { hand: [big.id], base: [unit.id] } }, defsOf(spell, unit, big));
    const [unitId] = namedIn(game, "p1", "base", unit.id);
    // The spell is already in the trash; add a card instance for it.
    game.edit((draft) => {
      const id = "technique-card" as CardInstanceId;
      draft.cards[id] = {
        ...draft.cards[unitId!]!,
        id,
        defId: spell.id,
        exhausted: false,
      };
      draft.players.p1.trash.push(id);
      draft.cards[unitId!]!.exhausted = true;
    });
    setPool(game, energyCost + 1, { fury: 2 });
    game.play(big.id);
    settlePlay(game, { yes: accept, objects: () => [unitId!] });
    return { game, spell, unitId: unitId! };
  };

  it("can be replayed from the trash after a card of cost 7 or more, then is banished", () => {
    const { game, spell, unitId } = fromTrash(true, 7);
    expect(namedIn(game, "p1", "banishment", spell.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", spell.id)).toHaveLength(0);
    expect(game.state.cards[unitId]!.exhausted).toBe(false);
  });

  it("stays in the trash when the player declines", () => {
    const { game, spell } = fromTrash(false, 7);
    expect(namedIn(game, "p1", "trash", spell.id)).toHaveLength(1);
  });

  it("does not trigger for a card that costs less than 7", () => {
    const { game, spell } = fromTrash(true, 6);
    expect(namedIn(game, "p1", "trash", spell.id)).toHaveLength(1);
  });
});

describe("Heartening Soul: When you play me, ready a friendly legend. Friendly legends have [Exhaust]: Give a unit +3 Might this turn.", () => {
  it("readies the legend and lets it give +3 Might by exhausting", () => {
    const soul = free("Heartening Soul");
    const legend = free("Lucian - Purifier");
    const unit = dummy("soul-unit", 2);
    const game = makeGame553(
      { p1: { hand: [soul.id], base: [unit.id], legend: legend.id } },
      defsOf(soul, legend, unit),
    );
    const [legendId] = namedIn(game, "p1", "legendZone", legend.id);
    const [unitId] = namedIn(game, "p1", "base", unit.id);
    game.edit((draft) => {
      draft.cards[legendId!]!.exhausted = true;
    });
    game.play(soul.id);
    settlePlay(game);
    expect(game.state.cards[legendId!]!.exhausted).toBe(false);
    const granted = activatedAbilitiesOf(game.state, game.defs, legendId!, providers).find((a) =>
      a.id.endsWith(":legendGiveMight"),
    );
    expect(granted).toBeDefined();
    activate(game, legendId!, granted!.id);
    settlePlay(game, { objects: () => [unitId!] });
    expect(mightNow(game, unitId!)).toBe(5);
    expect(game.state.cards[legendId!]!.exhausted).toBe(true);
  });

  it("gives no such ability to an enemy legend", () => {
    const soul = free("Heartening Soul");
    const legend = free("Lucian - Purifier");
    const game = makeGame553(
      { p1: { base: [soul.id] }, p2: { legend: legend.id } },
      defsOf(soul, legend),
    );
    const [enemyLegend] = namedIn(game, "p2", "legendZone", legend.id);
    const granted = activatedAbilitiesOf(game.state, game.defs, enemyLegend!, providers);
    expect(granted.some((a) => a.id.endsWith(":legendGiveMight"))).toBe(false);
  });
});

describe("Lingering Animus: I enter ready if a friendly unit or gear died this turn.", () => {
  it("enters ready after a friendly unit died this turn", () => {
    const animus = free("Lingering Animus");
    const fodder = dummy("animus-fodder", 1);
    const game = makeGame553(
      { p1: { hand: [killSpell.id, animus.id], base: [fodder.id] } },
      defsOf(animus, fodder, killSpell),
    );
    game.play(killSpell.id);
    settlePlay(game);
    expect(namedIn(game, "p1", "trash", fodder.id)).toHaveLength(1);
    game.play(animus.id);
    settlePlay(game);
    const [id] = namedIn(game, "p1", "base", animus.id);
    expect(game.state.cards[id!]!.exhausted).toBe(false);
  });

  it("enters exhausted when only an enemy unit died", () => {
    const animus = free("Lingering Animus");
    const foe = dummy("animus-foe", 1);
    const game = makeGame553(
      { p1: { hand: [killSpell.id, animus.id] }, p2: { base: [foe.id] } },
      defsOf(animus, foe, killSpell),
    );
    game.play(killSpell.id);
    settlePlay(game);
    game.play(animus.id);
    settlePlay(game);
    const [id] = namedIn(game, "p1", "base", animus.id);
    expect(game.state.cards[id!]!.exhausted).toBe(true);
  });
});

describe("Orianna - Exquisite: [Shield]. I don't deal combat damage unless there's a friendly gear here.", () => {
  // Orianna defends her battlefield against a 9 Might attacker: it is p2's turn.
  const combat = (withGear: boolean) => {
    const orianna = free("Orianna - Exquisite");
    const gear = free("Pillaged Armory");
    const foe = dummy("orianna-foe", 2);
    const game = makeGame553(
      { p1: { hand: withGear ? [gear.id] : [], base: [orianna.id] }, p2: { base: [foe.id] } },
      defsOf(orianna, gear, foe),
    );
    const [oriannaId] = namedIn(game, "p1", "base", orianna.id);
    const [foeId] = namedIn(game, "p2", "base", foe.id);
    placeAt(game, 0, "p1", [oriannaId!]);
    if (withGear) {
      game.play(gear.id, {
        location: { kind: "battlefield", id: game.state.battlefields[0]!.card },
      });
      settlePlay(game, { objects: () => [oriannaId!] });
      expect(game.state.battlefields[0]!.gear).toHaveLength(1);
    }
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    game.apply({
      type: "standardMove",
      seat: "p2",
      unitIds: [foeId!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    game.apply({ type: "passFocus", seat: "p2" });
    game.apply({ type: "passFocus", seat: "p1" });
    for (let guard = 0; guard < 60; guard++) {
      const decision = game.state.pendingDecision;
      if (decision !== null) {
        if (decision.kind === "assignCombatDamage") {
          const [option] = decision.options as unknown as {
            total: number;
            targets: { id: string; lethalRemaining?: number }[];
          }[];
          game.decide({ [option!.targets[0]!.id]: option!.total });
        } else game.decide([(decision.options as readonly string[])[0]!]);
        continue;
      }
      if (game.state.chain.items.length > 0) {
        game.passBoth();
        continue;
      }
      const focus = game.state.showdown?.focus ?? null;
      if (focus === null) break;
      game.apply({ type: "passFocus", seat: focus });
    }
    return { game, foeId: foeId! };
  };

  it("deals no combat damage with no friendly gear at the battlefield", () => {
    const { game, foeId } = combat(false);
    // The 2 Might attacker survives (it is recalled to its Base) and Orianna holds the field.
    expect(game.state.players.p2.trash).toHaveLength(0);
    expect(game.state.players.p2.base).toContain(foeId);
  });

  it("deals its combat damage when a friendly gear is at the battlefield", () => {
    const { game, foeId } = combat(true);
    expect(game.state.battlefields[0]!.units).not.toContain(foeId);
    expect(game.state.players.p2.trash).toHaveLength(1);
  });
});

describe("Rally for War: Choose an occupied enemy battlefield. Play three 1 Might Recruit unit tokens there.", () => {
  it("plays three Recruits at the occupied enemy battlefield", () => {
    const spell = free("Rally for War");
    const foe = dummy("rally-foe", 4);
    const game = makeGame553(
      { p1: { hand: [spell.id] }, p2: { base: [foe.id] } },
      defsOf(spell, foe),
    );
    const [foeId] = namedIn(game, "p2", "base", foe.id);
    placeAt(game, 1, "p2", [foeId!]);
    game.play(spell.id);
    settlePlay(game);
    const recruits = game.state.battlefields[1]!.units.filter(
      (id) => game.state.cards[id]?.defId === "token:Recruit",
    );
    expect(recruits).toHaveLength(3);
    for (const id of recruits) expect(game.state.cards[id]!.controller).toBe("p1");
    expect(game.state.battlefields[0]!.units).toHaveLength(0);
  });

  it("cannot be played when no enemy battlefield is occupied", () => {
    const spell = free("Rally for War");
    const game = makeGame553({ p1: { hand: [spell.id] } }, defsOf(spell));
    expect(() => game.play(spell.id)).toThrow();
  });
});

describe("Resplendent Rostrum: [Exhaust]: Draw 1 and channel 1 rune exhausted. When this becomes exhausted, give a friendly unit +3 Might this turn.", () => {
  it("draws, channels an exhausted rune and gives +3 Might", () => {
    const rostrum = free("Resplendent Rostrum");
    const unit = dummy("rostrum-unit", 2);
    const deck = dummy("rostrum-deck", 1);
    const game = makeGame553(
      {
        p1: {
          base: [rostrum.id, unit.id],
          mainDeck: [deck.id],
          runeDeck: [rune.id, rune.id],
        },
      },
      defsOf(rostrum, unit, deck, rune),
    );
    const [rostrumId] = namedIn(game, "p1", "base", rostrum.id);
    const [unitId] = namedIn(game, "p1", "base", unit.id);
    activate(game, rostrumId!, game.defs[rostrum.id]!.abilities![0]!.id);
    settlePlay(game, { objects: () => [unitId!] });
    expect(namedIn(game, "p1", "hand", deck.id)).toHaveLength(1);
    const runes = game.state.players.p1.base.filter(
      (id) => game.state.cards[id]?.defId === rune.id,
    );
    expect(runes).toHaveLength(1);
    expect(game.state.cards[runes[0]!]!.exhausted).toBe(true);
    expect(mightNow(game, unitId!)).toBe(5);
    expect(game.state.cards[rostrumId!]!.exhausted).toBe(true);
  });
});

describe("Sanctum Conservator: When you play a card with Energy cost 7 or more, ready me.", () => {
  const stage = (energyCost: number) => {
    const guard = free("Sanctum Conservator");
    const card = { ...dummy("conservator-card", 1), energyCost };
    const game = makeGame553({ p1: { hand: [card.id], base: [guard.id] } }, defsOf(guard, card));
    const [id] = namedIn(game, "p1", "base", guard.id);
    game.edit((draft) => {
      draft.cards[id!]!.exhausted = true;
    });
    setPool(game, energyCost);
    game.play(card.id);
    settlePlay(game);
    return { game, id: id! };
  };

  it("readies itself after a card with cost 7 or more", () => {
    const { game, id } = stage(7);
    expect(game.state.cards[id]!.exhausted).toBe(false);
  });

  it("stays exhausted after a cheaper card", () => {
    const { game, id } = stage(6);
    expect(game.state.cards[id]!.exhausted).toBe(true);
  });
});

describe("Shimmering Swimmer: You may kill a friendly unit or gear as an additional cost. If you paid it, deal 2 to a unit.", () => {
  const stage = (pay: boolean) => {
    const swimmer = free("Shimmering Swimmer");
    const fodder = dummy("swimmer-fodder", 1);
    const foe = dummy("swimmer-foe", 6);
    const game = makeGame553(
      { p1: { hand: [swimmer.id], base: [fodder.id] }, p2: { base: [foe.id] } },
      defsOf(swimmer, fodder, foe),
    );
    const [fodderId] = namedIn(game, "p1", "base", fodder.id);
    const [foeId] = namedIn(game, "p2", "base", foe.id);
    game.play(swimmer.id);
    settlePlay(game, {
      yes: pay,
      objects: (options) => [
        options.includes(foeId!) ? foeId! : options.includes(fodderId!) ? fodderId! : options[0]!,
      ],
    });
    return { game, fodder, foeId: foeId! };
  };

  it("kills a friendly permanent and deals 2 damage when the cost is paid", () => {
    const { game, fodder, foeId } = stage(true);
    expect(namedIn(game, "p1", "trash", fodder.id)).toHaveLength(1);
    expect(game.state.cards[foeId]!.damage).toBe(2);
  });

  it("deals nothing and kills nothing when the cost is declined", () => {
    const { game, fodder, foeId } = stage(false);
    expect(namedIn(game, "p1", "base", fodder.id)).toHaveLength(1);
    expect(game.state.cards[foeId]!.damage).toBe(0);
  });
});

describe("Storm Raptor: [Deflect]. When a stunned enemy unit dies here, draw 1.", () => {
  const stage = (stunned: boolean, enemyField: 0 | 1) => {
    const raptor = free("Storm Raptor");
    const foe = dummy("raptor-foe", 2);
    const deck = dummy("raptor-deck", 1);
    const game = makeGame553(
      {
        p1: { hand: [killSpell.id], base: [raptor.id], mainDeck: [deck.id, deck.id] },
        p2: { base: [foe.id] },
      },
      defsOf(raptor, foe, deck, killSpell),
    );
    const [raptorId] = namedIn(game, "p1", "base", raptor.id);
    const [foeId] = namedIn(game, "p2", "base", foe.id);
    placeAt(game, 0, "p1", [raptorId!]);
    placeAt(game, enemyField, "p2", [foeId!]);
    game.edit((draft) => {
      if (stunned) draft.cards[foeId!]!.stunned = true;
    });
    const before = game.state.players.p1.hand.length - 1;
    game.play(killSpell.id);
    settlePlay(game, { objects: () => [foeId!] });
    return { game, raptorId: raptorId!, before };
  };

  it("has Deflect", () => {
    const { game, raptorId } = stage(true, 0);
    expect(keywordValue(game, raptorId, "deflect")).toBeDefined();
  });

  it("draws 1 when a stunned enemy unit dies at its battlefield", () => {
    const { game, before } = stage(true, 0);
    expect(game.state.players.p1.hand).toHaveLength(before + 1);
  });

  it("draws nothing for an enemy that was not stunned", () => {
    const { game, before } = stage(false, 0);
    expect(game.state.players.p1.hand).toHaveLength(before);
  });

  it("draws nothing when the stunned enemy dies at another battlefield", () => {
    const { game, before } = stage(true, 1);
    expect(game.state.players.p1.hand).toHaveLength(before);
  });
});

describe("Whirling Twirligig: Exhaust: Gold; kill a gear: Recruit; kill a unit: Mech.", () => {
  const stage = () => {
    const twirligig = free("Whirling Twirligig");
    const fodderGear = free("Runeblade Anvil");
    const fodderUnit = dummy("twirligig-unit", 1);
    const game = makeGame553(
      { p1: { base: [twirligig.id, fodderGear.id, fodderUnit.id] } },
      defsOf(twirligig, fodderGear, fodderUnit),
    );
    const [id] = namedIn(game, "p1", "base", twirligig.id);
    const abilities = game.defs[twirligig.id]!.abilities!;
    const reset = () =>
      game.edit((draft) => {
        draft.cards[id!]!.exhausted = false;
      });
    return { game, id: id!, abilities, reset, fodderGear, fodderUnit };
  };

  it("plays an exhausted Gold token", () => {
    const { game, id, abilities } = stage();
    activate(game, id, abilities[0]!.id);
    settlePlay(game);
    const [gold] = namedIn(game, "p1", "base", "token:Gold");
    expect(gold).toBeDefined();
    expect(game.state.cards[gold!]!.exhausted).toBe(true);
    expect(game.state.cards[id]!.exhausted).toBe(true);
  });

  it("kills a friendly gear to play a Recruit", () => {
    const { game, id, abilities, fodderGear } = stage();
    const [gearId] = namedIn(game, "p1", "base", fodderGear.id);
    activate(game, id, abilities[1]!.id);
    settlePlay(game, { objects: (options) => [options.includes(gearId!) ? gearId! : options[0]!] });
    expect(namedIn(game, "p1", "trash", fodderGear.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", "token:Recruit")).toHaveLength(1);
  });

  it("kills a friendly unit to play a Mech", () => {
    const { game, id, abilities, fodderUnit } = stage();
    activate(game, id, abilities[2]!.id);
    settlePlay(game);
    expect(namedIn(game, "p1", "trash", fodderUnit.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", "token:Mech")).toHaveLength(1);
  });
});

describe("Ziggs - Short-Fused: When you play me, play a Bomb. Abilities of friendly gear deal 1 Bonus damage.", () => {
  const bomb = free("Bomb");
  const bombDeath = (withZiggs: boolean) => {
    const ziggs = free("Ziggs - Short-Fused");
    const foe = dummy("ziggs-foe", 9);
    const game = makeGame553(
      {
        p1: { hand: [killGearSpell.id], base: withZiggs ? [ziggs.id, bomb.id] : [bomb.id] },
        p2: { base: [foe.id] },
      },
      defsOf(ziggs, foe, bomb, killGearSpell),
    );
    const [bombId] = namedIn(game, "p1", "base", bomb.id);
    const [foeId] = namedIn(game, "p2", "base", foe.id);
    const ziggsIds = namedIn(game, "p1", "base", ziggs.id);
    game.edit((draft) => {
      draft.players.p1.base = draft.players.p1.base.filter(
        (id) => id !== bombId && !ziggsIds.includes(id),
      );
      draft.players.p2.base = [];
      draft.battlefields[0]!.gear = [bombId!];
      draft.battlefields[0]!.units = [foeId!, ...ziggsIds];
    });
    game.play(killGearSpell.id);
    settlePlay(game, { objects: (options) => [options[0]!] });
    return { game, foeId: foeId! };
  };

  it("adds 1 Bonus damage to a friendly Bomb's Deathknell", () => {
    const { game, foeId } = bombDeath(true);
    expect(game.state.cards[foeId]!.damage).toBe(3);
  });

  it("the Bomb deals plain 2 damage without Ziggs", () => {
    const { game, foeId } = bombDeath(false);
    expect(game.state.cards[foeId]!.damage).toBe(2);
  });

  it("plays a Bomb when it is played", () => {
    const ziggs = free("Ziggs - Short-Fused");
    const game = makeGame553({ p1: { hand: [ziggs.id] } }, defsOf(ziggs, bomb));
    game.play(ziggs.id);
    settlePlay(game);
    const onBoard = [
      ...game.state.players.p1.base,
      ...game.state.battlefields.flatMap((field) => field.gear),
    ].filter((id) => game.state.cards[id]?.defId === "token:Bomb");
    expect(onBoard).toHaveLength(1);
  });
});
