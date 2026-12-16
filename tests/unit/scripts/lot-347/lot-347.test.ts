import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { DEFAULT_RULES, getMight, hashState, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  rejectionOf,
  resolveAll,
  type Game,
} from "../lot-330/helpers";

const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);

const LOT = [
  "Gentlemen's Duel",
  "Draven - Showboat",
  "Get Excited!",
  "Stormbringer",
  "Last Breath",
  "Carnivorous Snapvine",
  "Challenge",
  "Dragon's Rage",
  "Yasuo - Remorseful",
  "Convergent Mutation",
  "Dr. Mundo - Expert",
  "Stare Down",
  "Yone - Blademaster",
  "Lucian - Gunslinger",
  "Rumble - Hotheaded",
  "Ancient Warmonger",
  "Kato the Arm",
  "Marching Orders",
] as const;

const IMPLEMENTED = [
  "Draven - Showboat",
  "Get Excited!",
  "Stormbringer",
  "Last Breath",
  "Carnivorous Snapvine",
  "Challenge",
  "Dragon's Rage",
  "Yasuo - Remorseful",
  "Dr. Mundo - Expert",
  "Stare Down",
  "Lucian - Gunslinger",
  "Rumble - Hotheaded",
  "Marching Orders",
] as const;

type Decision = NonNullable<Game["state"]["pendingDecision"]>;

function drive(game: Game, pick: (decision: Decision) => unknown) {
  for (let guard = 0; guard < 100; guard += 1) {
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

describe("#347: registered lot cards are Trainer-ready", () => {
  it("registers every implemented card of the lot", () => {
    for (const name of IMPLEMENTED) {
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });

  it("keeps the whole issued lot visible in the catalog", () => {
    for (const name of LOT) expect(findCatalogCard(name), name).toBeDefined();
  });
});

describe("Draven - Showboat: My Might is increased by your points.", () => {
  const draven = free("Draven - Showboat");
  const sergeant = free("Vanguard Sergeant");
  const defs = defsOf(draven, sergeant);

  it("adds your points to his Might and updates immediately", () => {
    const game = makeGame({ p1: { base: [draven.id] } }, defs);
    const [id] = namedIn(game, "p1", "base", draven.id);
    expect(mightOf(game, id!)).toBe(3);
    game.edit((draft) => {
      draft.players.p1.points = 2;
      draft.players.p2.points = 5;
    });
    expect(mightOf(game, id!)).toBe(5);
    game.edit((draft) => {
      draft.players.p1.points = 4;
    });
    expect(mightOf(game, id!)).toBe(7);
  });
});

describe("Last Breath: Ready a friendly unit. It deals damage equal to its Might to an enemy unit at a battlefield.", () => {
  const lastBreath = free("Last Breath");
  const sergeant = free("Vanguard Sergeant");
  const mega = free("Mega-Mech");
  const defs = defsOf(lastBreath, sergeant, mega);

  it("readies the chosen friendly unit and deals its Might to the enemy at a battlefield", () => {
    const game = makeGame(
      { p1: { hand: [lastBreath.id], base: [sergeant.id] }, p2: { base: [mega.id] } },
      defs,
    );
    const [mine] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", mega.id);
    game.edit((draft) => {
      draft.cards[mine!]!.exhausted = true;
    });
    placeAt(game, 0, "p2", [enemy!]);
    game.play(lastBreath.id);
    resolveAll(game);
    expect(game.state.cards[mine!]!.exhausted).toBe(false);
    expect(game.state.cards[enemy!]!.damage).toBe(4);
  });

  it("cannot be played without an enemy unit at a battlefield", () => {
    const game = makeGame(
      { p1: { hand: [lastBreath.id], base: [sergeant.id] }, p2: { base: [mega.id] } },
      defs,
    );
    expect(rejectionOf(() => game.play(lastBreath.id)).code).toBe("no_legal_targets");
  });
});

describe("Carnivorous Snapvine: When you play me, choose an enemy unit at a battlefield. We deal damage equal to our Mights to each other.", () => {
  const vine = free("Carnivorous Snapvine");
  const sergeant = free("Vanguard Sergeant");
  const defs = defsOf(vine, sergeant);

  it("chooses only enemy units at a battlefield and has both deal their Mights to each other", () => {
    const game = makeGame(
      {
        p1: { hand: [vine.id] },
        p2: { base: [sergeant.id, sergeant.id, sergeant.id] },
      },
      defs,
    );
    const [first, second, inBase] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [first!, second!]);
    game.play(vine.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([first!, second!].sort());
    expect(optionsOf(game)).not.toContain(inBase);
    game.decide([first!]);
    resolveAll(game);
    const [me] = namedIn(game, "p1", "base", vine.id);
    expect(mightOf(game, me!)).toBe(6);
    expect(game.state.cards[me!]!.damage).toBe(4);
    expect(namedIn(game, "p2", "trash", sergeant.id)).toHaveLength(1);
    expect(game.state.cards[first!]).toBeUndefined();
    expect(game.state.cards[second!]!.damage).toBe(0);
    expect(game.state.cards[inBase!]!.damage).toBe(0);
  });

  it("stays on the board without damage when no enemy unit is at a battlefield", () => {
    const game = makeGame({ p1: { hand: [vine.id] }, p2: { base: [sergeant.id] } }, defs);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    game.play(vine.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", vine.id)).toHaveLength(1);
    expect(game.state.cards[enemy!]!.damage).toBe(0);
  });
});

describe("Dragon's Rage: Move an enemy unit. Then choose another enemy unit at its destination. They deal damage equal to their Mights to each other.", () => {
  const rage = free("Dragon's Rage");
  const sergeant = free("Vanguard Sergeant");
  const petty = free("Petty Officer");
  const mega = free("Mega-Mech");
  const defs = defsOf(rage, sergeant, petty, mega);

  it("moves an enemy and makes it fight another enemy at the destination", () => {
    const game = makeGame(
      {
        p1: { hand: [rage.id] },
        p2: { base: [sergeant.id, sergeant.id, mega.id, petty.id] },
      },
      defs,
    );
    const [moved, elsewhere] = namedIn(game, "p2", "base", sergeant.id);
    const [atDest, bystander] = namedIn(game, "p2", "base", mega.id).concat(
      namedIn(game, "p2", "base", petty.id),
    );
    const field1 = game.state.battlefields[1]!.card;
    placeAt(game, 0, "p2", [elsewhere!]);
    placeAt(game, 1, "p2", [atDest!, bystander!]);
    game.edit((draft) => {
      draft.players.p2.base = [moved!];
    });

    const chooseOptions: (readonly string[])[] = [];
    game.play(rage.id);
    drive(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        const options = decision.options as readonly string[];
        chooseOptions.push(options);
        return chooseOptions.length === 1 ? [moved!] : [atDest!];
      }
      if (decision.kind === "chooseLocation") {
        expect(decision.options as readonly string[]).toContain(field1);
        return field1;
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect([...chooseOptions[0]!].sort()).toEqual([moved!, elsewhere!, atDest!, bystander!].sort());
    expect([...chooseOptions[1]!].sort()).toEqual([atDest!, bystander!].sort());
    expect(chooseOptions[1]).not.toContain(moved);
    expect(game.state.cards[atDest!]!.damage).toBe(4);
    expect(game.state.cards[bystander!]!.damage).toBe(0);
    expect(namedIn(game, "p2", "trash", sergeant.id)).toHaveLength(1);
    expect(game.state.cards[moved!]).toBeUndefined();
    expect(game.state.battlefields[0]!.units).toEqual([elsewhere!]);
  });

  it("only moves when its destination has no other enemy unit", () => {
    const game = makeGame({ p1: { hand: [rage.id] }, p2: { base: [sergeant.id] } }, defs);
    const [moved] = namedIn(game, "p2", "base", sergeant.id);
    const field0 = game.state.battlefields[0]!.card;
    game.play(rage.id);
    drive(game, (decision) => {
      if (decision.kind === "chooseObjects") return [moved!];
      if (decision.kind === "chooseLocation") return field0;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.battlefields[0]!.units).toEqual([moved!]);
    expect(game.state.cards[moved!]!.damage).toBe(0);
  });

  it("cannot be played without an enemy unit", () => {
    const game = makeGame({ p1: { hand: [rage.id] } }, defs);
    expect(rejectionOf(() => game.play(rage.id)).code).toBe("no_legal_targets");
  });
});

describe("Yasuo - Remorseful: When I attack, deal damage equal to my Might to an enemy unit here.", () => {
  const yasuo = free("Yasuo - Remorseful");
  const sergeant = free("Vanguard Sergeant");
  const mega = free("Mega-Mech");
  const defs = defsOf(yasuo, sergeant, mega);

  it("deals his Might to an enemy unit here when he attacks", () => {
    const game = makeGame({ p1: { base: [yasuo.id] }, p2: { base: [mega.id, sergeant.id] } }, defs);
    const [mine] = namedIn(game, "p1", "base", yasuo.id);
    const [here] = namedIn(game, "p2", "base", mega.id);
    const [away] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [here!]);
    attack(game, [mine!]);
    resolveAll(game);
    expect(game.state.cards[here!]!.damage).toBe(6);
    expect(game.state.cards[away!]!.damage).toBe(0);
  });

  it("does not trigger when he defends", () => {
    const game = makeGame({ p1: { base: [sergeant.id] }, p2: { base: [yasuo.id] } }, defs);
    const [attacker] = namedIn(game, "p1", "base", sergeant.id);
    const [defender] = namedIn(game, "p2", "base", yasuo.id);
    placeAt(game, 0, "p2", [defender!]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [attacker!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    resolveAll(game);
    expect(game.state.cards[attacker!]!.damage).toBe(0);
  });
});

describe("Lucian - Gunslinger: [Assault]. When I attack, deal damage equal to my [Assault] to an enemy unit here.", () => {
  const lucian = free("Lucian - Gunslinger");
  const mega = free("Mega-Mech");
  const square = free("Square Up");
  const defs = defsOf(lucian, mega, square);

  it("deals his Assault, not his Might, to an enemy unit here", () => {
    const game = makeGame({ p1: { base: [lucian.id] }, p2: { base: [mega.id] } }, defs);
    const [mine] = namedIn(game, "p1", "base", lucian.id);
    const [enemy] = namedIn(game, "p2", "base", mega.id);
    placeAt(game, 0, "p2", [enemy!]);
    attack(game, [mine!]);
    resolveAll(game);
    expect(game.state.cards[enemy!]!.damage).toBe(1);
  });

  it("includes Assault granted this turn", () => {
    const game = makeGame(
      { p1: { hand: [square.id], base: [lucian.id] }, p2: { base: [mega.id] } },
      defs,
    );
    const [mine] = namedIn(game, "p1", "base", lucian.id);
    const [enemy] = namedIn(game, "p2", "base", mega.id);
    placeAt(game, 0, "p2", [enemy!]);
    game.play(square.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    game.decide([mine!]);
    resolveAll(game);
    attack(game, [mine!]);
    resolveAll(game);
    expect(game.state.cards[enemy!]!.damage).toBe(5);
  });

  it("does nothing without an enemy unit here", () => {
    const game = makeGame({ p1: { base: [lucian.id] }, p2: { base: [mega.id] } }, defs);
    const [mine] = namedIn(game, "p1", "base", lucian.id);
    const [away] = namedIn(game, "p2", "base", mega.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [mine!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    resolveAll(game);
    expect(game.state.cards[away!]!.damage).toBe(0);
  });
});

describe("Marching Orders: [Action]. [Repeat] :rb_energy_3:. Choose a friendly unit anywhere and an enemy unit at a battlefield. They deal damage equal to their Mights to each other.", () => {
  const orders = free("Marching Orders");
  const mega = free("Mega-Mech");
  const sergeant = free("Vanguard Sergeant");
  const defs = defsOf(orders, mega, sergeant);

  it("lets a friendly unit anywhere fight an enemy unit at a battlefield", () => {
    const game = makeGame(
      { p1: { hand: [orders.id], base: [mega.id] }, p2: { base: [sergeant.id, sergeant.id] } },
      defs,
    );
    const [mine] = namedIn(game, "p1", "base", mega.id);
    const [atField, inBase] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [atField!]);
    game.play(orders.id);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(game.state.cards[mine!]!.damage).toBe(4);
    expect(namedIn(game, "p2", "trash", sergeant.id)).toHaveLength(1);
    expect(game.state.cards[atField!]).toBeUndefined();
    expect(game.state.cards[inBase!]!.damage).toBe(0);
  });

  it("cannot be played without an enemy unit at a battlefield", () => {
    const game = makeGame(
      { p1: { hand: [orders.id], base: [mega.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    expect(rejectionOf(() => game.play(orders.id)).code).toBe("no_legal_targets");
  });

  it("Repeat pays [3] and resolves the effect a second time with new targets", () => {
    const game = makeGame(
      {
        p1: { hand: [orders.id], base: [mega.id, mega.id] },
        p2: { base: [sergeant.id, sergeant.id] },
      },
      defs,
    );
    const [mine] = namedIn(game, "p1", "base", mega.id);
    const [enemyA, enemyB] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemyA!, enemyB!]);
    game.edit((draft) => {
      draft.runePools.p1.energy = 3;
    });
    let enemyPick = 0;
    const enemies = [enemyA!, enemyB!];
    game.play(orders.id);
    drive(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        const options = decision.options as readonly string[];
        if (options.includes(enemyA!)) return [enemies[enemyPick++]!];
        return [mine!];
      }
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(enemyPick).toBe(2);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(namedIn(game, "p2", "trash", sergeant.id)).toHaveLength(2);
    expect(game.state.cards[enemyA!]).toBeUndefined();
    expect(game.state.cards[enemyB!]).toBeUndefined();
  });

  it("declining Repeat leaves the energy unspent and resolves once", () => {
    const game = makeGame(
      { p1: { hand: [orders.id], base: [mega.id] }, p2: { base: [sergeant.id, sergeant.id] } },
      defs,
    );
    const [enemyA, enemyB] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemyA!, enemyB!]);
    game.edit((draft) => {
      draft.runePools.p1.energy = 3;
    });
    game.play(orders.id);
    drive(game, (decision) => {
      if (decision.kind === "chooseObjects") return [enemyA!];
      if (decision.kind === "yesNo") return false;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.runePools.p1.energy).toBe(3);
    expect(namedIn(game, "p2", "trash", sergeant.id)).toHaveLength(1);
    expect(game.state.cards[enemyA!]).toBeUndefined();
    expect(game.state.cards[enemyB!]!.damage).toBe(0);
  });
});

describe("existing scripts of the lot keep their edge cases covered", () => {
  it("Get Excited! rejects a play without an enemy unit at a battlefield", () => {
    const excited = free("Get Excited!");
    const sergeant = free("Vanguard Sergeant");
    const game = makeGame(
      { p1: { hand: [excited.id, sergeant.id] }, p2: { base: [sergeant.id] } },
      defsOf(excited, sergeant),
    );
    expect(rejectionOf(() => game.play(excited.id)).code).toBe("no_legal_targets");
  });

  it("Stormbringer rejects a play without a friendly unit in your base", () => {
    const storm = free("Stormbringer");
    const sergeant = free("Vanguard Sergeant");
    const game = makeGame(
      { p1: { hand: [storm.id] }, p2: { base: [sergeant.id] } },
      defsOf(storm, sergeant),
    );
    expect(rejectionOf(() => game.play(storm.id)).code).toBe("no_legal_targets");
  });

  it("Challenge rejects missing targets", () => {
    const challenge = free("Challenge");
    const sergeant = free("Vanguard Sergeant");
    const defs = defsOf(challenge, sergeant);
    const noFriendly = makeGame(
      { p1: { hand: [challenge.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    expect(rejectionOf(() => noFriendly.play(challenge.id)).code).toBe("no_legal_targets");
    const noEnemy = makeGame({ p1: { hand: [challenge.id], base: [sergeant.id] } }, defs);
    expect(rejectionOf(() => noEnemy.play(challenge.id)).code).toBe("no_legal_targets");
  });

  it("Stare Down rejects a play without a friendly unit", () => {
    const stare = free("Stare Down");
    const sergeant = free("Vanguard Sergeant");
    const game = makeGame(
      { p1: { hand: [stare.id] }, p2: { base: [sergeant.id] } },
      defsOf(stare, sergeant),
    );
    expect(rejectionOf(() => game.play(stare.id)).code).toBe("no_legal_targets");
  });

  it("Rumble - Hotheaded offers its may trigger and declining keeps the Mech in the trash", () => {
    const rumble = free("Rumble - Hotheaded");
    const poro = free("Daring Poro");
    const mech = free("Carrion Dredger");
    const defs = defsOf(rumble, poro, mech);
    const game = makeGame(
      { p1: { base: [rumble.id, poro.id], hand: [mech.id] }, p2: { mainDeck: [poro.id] } },
      defs,
    );
    const [poroId] = namedIn(game, "p1", "base", poro.id);
    const [rumbleId] = namedIn(game, "p1", "base", rumble.id);
    const mechId = game.state.players.p1.hand[0]!;
    game.edit((draft) => {
      draft.players.p1.trash.push(mechId);
      draft.players.p1.hand = [];
    });
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [rumbleId!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    game.apply({ type: "passFocus", seat: "p1" });
    game.apply({ type: "passFocus", seat: "p2" });
    drive(game, (decision) => {
      if (decision.kind === "yesNo") return false;
      if (decision.kind === "chooseObjects") return [poroId!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "trash", mech.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", mech.id)).toHaveLength(0);
    void poroId;
  });

  it("replays the new scripts deterministically", () => {
    const draven = free("Draven - Showboat");
    const vine = free("Carnivorous Snapvine");
    const sergeant = free("Vanguard Sergeant");
    const defs = defsOf(draven, vine, sergeant);
    const run = () => {
      const game = makeGame(
        {
          p1: { base: [draven.id], hand: [vine.id] },
          p2: { base: [sergeant.id, sergeant.id], mainDeck: [sergeant.id, sergeant.id] },
        },
        defs,
      );
      const [enemy] = namedIn(game, "p2", "base", sergeant.id);
      placeAt(game, 0, "p2", [enemy!]);
      game.play(vine.id);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
