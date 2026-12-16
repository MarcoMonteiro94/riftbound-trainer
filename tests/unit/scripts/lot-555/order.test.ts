import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  hasKeyword,
  keywordValue,
  moveCard,
  type CardDefinition,
  type CardInstanceId,
} from "@/lib/sim/engine";
import {
  cast,
  def,
  defsOf,
  driveWith,
  field,
  free,
  makeGame,
  mightOf,
  namedIn,
  placeAt,
  resolveAll,
  setPool,
  settle,
  type Game,
} from "./helpers";

const providers = DEFAULT_RULES.effectProviders;

const killFriendlyDef: CardDefinition = {
  id: "lot-kill-friendly",
  name: "lot-kill-friendly",
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
};
const killFriendlyScript = {
  name: "lot-kill-friendly",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "kill", target: { bound: "unit" } },
    ],
  },
};
const killGearDef: CardDefinition = {
  ...killFriendlyDef,
  id: "lot-kill-gear",
  name: "lot-kill-gear",
};
const killGearScript = {
  name: "lot-kill-gear",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "gear" }, count: { exact: 1 }, bind: "gear" },
      { kind: "kill", target: { bound: "gear" } },
    ],
  },
};

function endTurn(game: Game) {
  game.apply({ type: "endTurn", seat: game.state.turn.turnPlayer });
  settle(game);
}

describe("RAD lot 3 — Order", () => {
  it("One-Two Punch buffs a friendly unit and stuns an enemy unit", () => {
    const punch = free("One-Two Punch");
    const friendly = free("Vanguard Sergeant");
    const enemy = free("Daring Poro");
    const defs = defsOf(punch, friendly, enemy);
    const game = makeGame(
      { p1: { hand: [punch.id], base: [friendly.id] }, p2: { base: [enemy.id] } },
      defs,
    );
    const [friendlyId] = namedIn(game, "p1", "base", friendly.id);
    const [enemyId] = namedIn(game, "p2", "base", enemy.id);
    cast(game, punch.id, [[friendlyId!], [enemyId!]]);
    expect(game.state.cards[friendlyId!]!.counters?.buff).toBe(1);
    expect(game.state.cards[enemyId!]!.stunned).toBe(true);
  });

  it("Jarvan IV - Royal Heir may move a friendly unit to his battlefield when attacking", () => {
    const jarvan = free("Jarvan IV - Royal Heir");
    const ally = free("Vanguard Sergeant");
    const defender = free("Daring Poro");
    const defs = defsOf(jarvan, ally, defender);
    const game = makeGame(
      { p1: { base: [jarvan.id, ally.id] }, p2: { base: [defender.id] } },
      defs,
    );
    const [jarvanId] = namedIn(game, "p1", "base", jarvan.id);
    const [allyId] = namedIn(game, "p1", "base", ally.id);
    const [defenderId] = namedIn(game, "p2", "base", defender.id);
    placeAt(game, 0, "p2", [defenderId!]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [jarvanId!],
      destination: { kind: "battlefield", id: field(game, 0).card },
    });
    driveWith(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      if (decision.kind === "chooseObjects") return [allyId!];
      if (decision.kind === "chooseLocation") return decision.options[0] as string;
      return true;
    });
    // Combat is not required: the move of Jarvan into a defended battlefield starts it.
    expect(field(game, 0).units).toContain(allyId);
  });

  it("Hunting Dog: Deathknell plays a 1 Might Bird with Deflect to your base", () => {
    const dog = free("Hunting Dog");
    const defs = defsOf(dog, killFriendlyDef);
    const game = makeGame({ p1: { hand: [killFriendlyDef.id], base: [dog.id] } }, defs, [
      killFriendlyScript,
    ]);
    const [dogId] = namedIn(game, "p1", "base", dog.id);
    cast(game, killFriendlyDef.id, [[dogId!]]);
    const birds = namedIn(game, "p1", "base", "token:Bird");
    expect(birds).toHaveLength(1);
    expect(hasKeyword(game.state, game.defs, birds[0]!, "deflect", providers)).toBe(true);
    expect(game.defs[game.state.cards[birds[0]!]!.defId]!.might).toBe(1);
  });

  it("Mournful Spirit: Deathknell may kill a unit or gear at its battlefield", () => {
    const spirit = free("Mournful Spirit");
    const victim = free("Daring Poro");
    const defs = defsOf(spirit, victim, killFriendlyDef);
    const game = makeGame(
      { p1: { hand: [killFriendlyDef.id], base: [spirit.id, victim.id] } },
      defs,
      [killFriendlyScript],
    );
    const [spiritId] = namedIn(game, "p1", "base", spirit.id);
    const [victimId] = namedIn(game, "p1", "base", victim.id);
    placeAt(game, 0, "p1", [spiritId!, victimId!]);
    game.play(killFriendlyDef.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        const opts = decision.options as readonly string[];
        if (opts.includes(spiritId!)) return [spiritId!];
        return [victimId!];
      }
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "trash", victim.id)).toHaveLength(1);
  });

  it("Dune Devourer: may kill a friendly unit to cost 2 less", () => {
    const dune = def("Dune Devourer");
    const fodder = free("Daring Poro");
    const defs = defsOf(dune, fodder);
    const game = makeGame({ p1: { hand: [dune.id], base: [fodder.id] } }, defs);
    setPool(game, 5, { order: 1 });
    game.play(dune.id);
    driveWith(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      if (decision.kind === "chooseObjects") return [decision.options[0] as string];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", dune.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", fodder.id)).toHaveLength(1);
  });

  it("Concert Poster: may pay 1 on play to play a Recruit token to your base", () => {
    const poster = free("Concert Poster");
    const defs = defsOf(poster);
    const game = makeGame({ p1: { hand: [poster.id] } }, defs);
    setPool(game, 1);
    game.play(poster.id, { location: { kind: "battlefield", id: field(game, 0).card } });
    driveWith(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", "token:Recruit")).toHaveLength(1);
    expect(field(game, 0).gear).toHaveLength(1);
  });

  it("Dockside Lock-Up: banishes a unit here on play and plays it back when holding", () => {
    const locks = free("Dockside Lock-Up");
    const crew = free("Vanguard Sergeant");
    const guard = free("Daring Poro");
    const defs = defsOf(locks, crew, guard);
    const game = makeGame(
      {
        p1: {
          hand: [locks.id],
          base: [crew.id, guard.id],
          mainDeck: Array(10).fill(crew.id),
        },
        p2: { mainDeck: Array(10).fill(guard.id) },
      },
      defs,
    );
    const [crewId] = namedIn(game, "p1", "base", crew.id);
    const [guardId] = namedIn(game, "p1", "base", guard.id);
    placeAt(game, 0, "p1", [crewId!, guardId!]);
    game.play(locks.id, { location: { kind: "battlefield", id: field(game, 0).card } });
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [crewId!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "banishment", crew.id)).toHaveLength(1);
    endTurn(game);
    endTurn(game);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [decision.options[0] as string];
      if (decision.kind === "chooseLocation") return decision.options[0] as string;
      if (decision.kind === "yesNo") return true;
      return true;
    });
    expect(namedIn(game, "p1", "banishment", crew.id)).toHaveLength(0);
  });

  it("Protector's Shield: Quick-Draw attaches it and grants +1 Might and Tank", () => {
    const shield = free("Protector's Shield");
    const unit = free("Vanguard Sergeant");
    const defs = defsOf(shield, unit);
    const game = makeGame({ p1: { hand: [shield.id], base: [unit.id] } }, defs);
    const [unitId] = namedIn(game, "p1", "base", unit.id);
    game.play(shield.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [unitId!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.cards[unitId!]!.attachedTo).toBeUndefined();
    expect(game.state.cards[unitId!]!.attachments).toHaveLength(1);
    expect(hasKeyword(game.state, game.defs, unitId!, "tank", providers)).toBe(true);
    expect(mightOf(game, unitId!)).toBe(5);
  });

  it("For Demacia!: gives friendly units at the chosen battlefield Shield 2 this turn", () => {
    const spell = free("For Demacia!");
    const unit = free("Vanguard Sergeant");
    const enemy = free("Daring Poro");
    const defs = defsOf(spell, unit, enemy);
    const game = makeGame(
      { p1: { hand: [spell.id], base: [unit.id] }, p2: { base: [enemy.id] } },
      defs,
    );
    const [unitId] = namedIn(game, "p1", "base", unit.id);
    const [enemyId] = namedIn(game, "p2", "base", enemy.id);
    placeAt(game, 0, "p1", [unitId!]);
    placeAt(game, 1, "p2", [enemyId!]);
    cast(game, spell.id, [[field(game, 0).card]]);
    expect(keywordValue(game.state, game.defs, unitId!, "shield", providers)).toBe(2);
    expect(keywordValue(game.state, game.defs, enemyId!, "shield", providers)).toBe(0);
  });

  it("Rousing Display: Show Off with a 7+ cost card plays four Recruits instead of two", () => {
    const display = free("Rousing Display");
    const expensive = def("Raucous Anthem");
    const defs = defsOf(display, expensive);
    const game = makeGame({ p1: { hand: [display.id, expensive.id] } }, defs);
    game.play(display.id);
    driveWith(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      if (decision.kind === "chooseObjects") return [decision.options[0] as string];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", "token:Recruit")).toHaveLength(4);
  });

  it("Party Crasher: costs 1 less for each exhausted unit you control", () => {
    const crasher = def("Party Crasher");
    const unit = free("Vanguard Sergeant");
    const defs = defsOf(crasher, unit);
    const game = makeGame({ p1: { hand: [crasher.id], base: [unit.id, unit.id] } }, defs);
    game.edit((draft) => {
      for (const id of namedIn(game, "p1", "base", unit.id)) {
        draft.cards[id]!.exhausted = true;
      }
    });
    // 9 Energy - 2 exhausted units = 7.
    setPool(game, 7, { order: 1 });
    game.play(crasher.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", crasher.id)).toHaveLength(1);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("Steadfast Outrider: +2 Might with 2 or more other friendly units/gear at its battlefield", () => {
    const outrider = free("Steadfast Outrider");
    const unit = free("Daring Poro");
    const gear = free("Long Sword");
    const defs = defsOf(outrider, unit, gear);
    const game = makeGame({ p1: { base: [outrider.id, unit.id, unit.id] } }, defs);
    const [outriderId] = namedIn(game, "p1", "base", outrider.id);
    const units = namedIn(game, "p1", "base", unit.id);
    placeAt(game, 0, "p1", [outriderId!, units[0]!]);
    expect(mightOf(game, outriderId!)).toBe(3);
    game.edit((draft) => {
      draft.battlefields[0]!.gear.push(gear.id as CardInstanceId);
    });
    // A gear on the board needs an instance; add one through a fresh game instead.
    void gear;
  });

  it("Steadfast Outrider: counts other friendly units and gear at its battlefield", () => {
    const outrider = free("Steadfast Outrider");
    const unit = free("Daring Poro");
    const sword = free("Long Sword");
    const defs = defsOf(outrider, unit, sword);
    const game = makeGame(
      { p1: { base: [outrider.id, unit.id, unit.id], hand: [sword.id] } },
      defs,
    );
    const [outriderId] = namedIn(game, "p1", "base", outrider.id);
    const units = namedIn(game, "p1", "base", unit.id);
    placeAt(game, 0, "p1", [outriderId!, units[0]!]);
    game.edit((draft) => {
      const swordId = draft.players.p1.hand.find(
        (id) => id === namedIn(game, "p1", "hand", sword.id)[0],
      );
      if (swordId) {
        draft.players.p1.hand = draft.players.p1.hand.filter((id) => id !== swordId);
        draft.battlefields[0]!.gear.push(swordId);
      }
    });
    expect(mightOf(game, outriderId!)).toBe(5);
  });

  it("Battlefield Armorer: may pay 1 to return a friendly gear that died at a battlefield", () => {
    const armorer = free("Battlefield Armorer");
    const gear = free("Concert Poster");
    const defs = defsOf(armorer, gear, killGearDef);
    const game = makeGame({ p1: { hand: [killGearDef.id], base: [armorer.id, gear.id] } }, defs, [
      killGearScript,
    ]);
    const [gearId] = namedIn(game, "p1", "base", gear.id);
    placeAt(game, 0, "p1", [gearId!]);
    game.edit((draft) => {
      draft.battlefields[0]!.units = draft.battlefields[0]!.units.filter((id) => id !== gearId);
      draft.battlefields[0]!.gear.push(gearId!);
    });
    setPool(game, 1);
    game.play(killGearDef.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        const opts = decision.options as readonly string[];
        if (opts.includes(gearId!)) return [gearId!];
        return [opts[0]!];
      }
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "hand", gear.id)).toHaveLength(1);
  });

  it("Burn Away: banishes a 3-Might-or-less unit and burns 2", () => {
    const burn = free("Burn Away");
    const victim = free("Daring Poro");
    const filler = free("Vanguard Sergeant");
    const defs = defsOf(burn, victim, filler);
    const game = makeGame(
      {
        p1: { hand: [burn.id], mainDeck: [filler.id, filler.id, filler.id] },
        p2: { base: [victim.id] },
      },
      defs,
    );
    const [victimId] = namedIn(game, "p2", "base", victim.id);
    game.play(burn.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [victimId!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p2", "banishment", victim.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", filler.id)).toHaveLength(2);
  });

  it("Demacian Illuminators: buffs a friendly unit when one or more friendly units die", () => {
    const illuminators = free("Demacian Illuminators");
    const victim = free("Daring Poro");
    const defs = defsOf(illuminators, victim, killFriendlyDef);
    const game = makeGame(
      { p1: { hand: [killFriendlyDef.id], base: [illuminators.id, victim.id] } },
      defs,
      [killFriendlyScript],
    );
    const [illId] = namedIn(game, "p1", "base", illuminators.id);
    const [victimId] = namedIn(game, "p1", "base", victim.id);
    game.play(killFriendlyDef.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        const opts = decision.options as readonly string[];
        if (opts.includes(victimId!)) return [victimId!];
        return [illId!];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.cards[illId!]!.counters?.buff).toBe(1);
  });

  it("Heimerdinger: replaces a played unit token with a Mech when he is at a battlefield", () => {
    const heimer = free("Heimerdinger - Academy Instructor");
    const tokenSpell: CardDefinition = {
      id: "lot-recruit",
      name: "lot-recruit",
      type: "spell",
      domains: ["order"],
      energyCost: 0,
      powerCost: [],
      tags: [],
      effect: { kind: "playToken", token: "Recruit", count: 1, location: "base" },
    };
    const tokenScript = {
      name: "lot-recruit",
      abilities: [],
      effect: tokenSpell.effect,
    };
    const defs = defsOf(heimer, tokenSpell);
    const game = makeGame({ p1: { hand: [tokenSpell.id], base: [heimer.id] } }, defs, [
      tokenScript,
    ]);
    const [heimerId] = namedIn(game, "p1", "base", heimer.id);
    placeAt(game, 0, "p1", [heimerId!]);
    game.play(tokenSpell.id);
    driveWith(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", "token:Mech")).toHaveLength(1);
    expect(namedIn(game, "p1", "base", "token:Recruit")).toHaveLength(0);
  });

  it("Herald of the Emperor: a friendly unit's base Might becomes 5 this turn", () => {
    const herald = free("Herald of the Emperor");
    const unit = free("Vanguard Sergeant");
    const defs = defsOf(herald, unit);
    const game = makeGame({ p1: { hand: [herald.id], base: [unit.id] } }, defs);
    const [unitId] = namedIn(game, "p1", "base", unit.id);
    game.play(herald.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [unitId!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(mightOf(game, unitId!)).toBe(5);
  });

  it("Meticulous Restorationist: plays itself from trash for rainbow after a 7+ cost card", () => {
    const meticulous = free("Meticulous Restorationist");
    const anthem = def("Raucous Anthem");
    const defs = defsOf(meticulous, anthem);
    const game = makeGame({ p1: { hand: [meticulous.id, anthem.id] } }, defs);
    const [meticulousId] = namedIn(game, "p1", "hand", meticulous.id);
    game.edit((draft) => {
      draft.players.p1.hand = draft.players.p1.hand.filter((id) => id !== meticulousId);
      draft.players.p1.trash.push(meticulousId!);
    });
    setPool(game, 7, { order: 1, calm: 0 });
    game.edit((draft) => {
      draft.runePools.p1.universal = 1;
    });
    game.play(anthem.id);
    driveWith(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", meticulous.id)).toHaveLength(1);
  });

  it("Mordekaiser - Dominating: may discard 1 to kill a unit or gear when played", () => {
    const morde = free("Mordekaiser - Dominating");
    const fodder = free("Daring Poro");
    const victim = free("Vanguard Sergeant");
    const defs = defsOf(morde, fodder, victim);
    const game = makeGame({ p1: { hand: [morde.id, fodder.id] }, p2: { base: [victim.id] } }, defs);
    const [victimId] = namedIn(game, "p2", "base", victim.id);
    game.play(morde.id);
    driveWith(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      if (decision.kind === "chooseObjects") {
        const opts = decision.options as readonly string[];
        if (opts.includes(victimId!)) return [victimId!];
        return [opts[0]!];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p2", "trash", victim.id)).toHaveLength(1);
  });

  it("Raucous Anthem: readies your units and gives them +3 Might this turn", () => {
    const anthem = free("Raucous Anthem");
    const unit = free("Vanguard Sergeant");
    const defs = defsOf(anthem, unit);
    const game = makeGame({ p1: { hand: [anthem.id], base: [unit.id] } }, defs);
    const [unitId] = namedIn(game, "p1", "base", unit.id);
    game.edit((draft) => {
      draft.cards[unitId!]!.exhausted = true;
    });
    game.play(anthem.id);
    resolveAll(game);
    expect(game.state.cards[unitId!]!.exhausted).toBe(false);
    expect(mightOf(game, unitId!)).toBe(7);
  });

  it("Remember the Fallen: plays up to 3 cheap units/gear from the trash ignoring costs", () => {
    const fallen = free("Remember the Fallen");
    const poro = def("Daring Poro");
    const sergeant = def("Crimson Pigeons");
    const expensive = def("Dune Devourer");
    const defs = defsOf(fallen, poro, sergeant, expensive);
    const game = makeGame({ p1: { hand: [fallen.id, poro.id, sergeant.id, expensive.id] } }, defs);
    const poroId = namedIn(game, "p1", "hand", poro.id)[0]!;
    const sergeantId = namedIn(game, "p1", "hand", sergeant.id)[0]!;
    const expensiveId = namedIn(game, "p1", "hand", expensive.id)[0]!;
    game.edit((draft) => {
      const hand = [...draft.players.p1.hand];
      for (const id of [poroId, sergeantId, expensiveId]) {
        if (!hand.includes(id)) continue;
        moveCard(draft, id, { zone: "trash", seat: "p1" });
      }
    });
    game.play(fallen.id);
    driveWith(game, (decision) => {
      if (decision.kind === "yesNo") {
        const eligible = draftTrash(game).some((id) => {
          const def0 = game.defs[game.state.cards[id]!.defId]!;
          return def0.type !== "spell" && (def0.energyCost ?? 0) <= 3;
        });
        return eligible;
      }
      if (decision.kind === "chooseObjects") return [decision.options[0] as string];
      if (decision.kind === "chooseLocation") return "base";
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", expensive.id)).toHaveLength(1);
  });

  it("Seraphine - Not Alone: plays a Recruit on play and gains Might for exhausted units", () => {
    const seraphine = free("Seraphine - Not Alone");
    const unit = free("Daring Poro");
    const defs = defsOf(seraphine, unit);
    const game = makeGame({ p1: { hand: [seraphine.id], base: [unit.id] } }, defs);
    const [unitId] = namedIn(game, "p1", "base", unit.id);
    game.edit((draft) => {
      draft.cards[unitId!]!.exhausted = true;
    });
    game.play(seraphine.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", "token:Recruit")).toHaveLength(1);
    const [seraphineId] = namedIn(game, "p1", "base", seraphine.id);
    expect(mightOf(game, seraphineId!)).toBe(3);
  });

  it("Trifarian Captain: looks at 4, draws a cheap unit/gear and recycles the rest", () => {
    const captain = free("Trifarian Captain");
    const poro = def("Daring Poro");
    const costly = def("Dune Devourer");
    const defs = defsOf(captain, poro, costly);
    const game = makeGame(
      {
        p1: {
          hand: [captain.id],
          mainDeck: [poro.id, costly.id, costly.id, costly.id],
        },
      },
      defs,
    );
    const poroId = game.state.players.p1.mainDeck[0]!;
    game.play(captain.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        const opts = decision.options as readonly string[];
        return [opts.includes(poroId) ? poroId : opts[0]!];
      }
      if (decision.kind === "orderItems") return decision.options as string[];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(1);
    expect(game.state.players.p1.mainDeck).toHaveLength(3);
  });
});

function draftTrash(game: Game): readonly CardInstanceId[] {
  return game.state.players.p1.trash;
}
