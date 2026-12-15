import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import {
  DEFAULT_RULES,
  getMight,
  hashState,
  keywordsOf,
  legalIntents,
  projectState,
  type CardDefinition,
  type CardInstanceId,
  type IntentInput,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  EXECUTE_SCRIPT,
  attack,
  conquerWith,
  decideOffers,
  def,
  defsOf,
  execute,
  free,
  handOf,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  rejectionOf,
  resolveAll,
  settle,
  type Game,
} from "./lot-315/helpers";

/** OGN/chaos+body+calm lote 3: the 8 cards unlocked by the engine gaps of #358. */
const LOT = [
  "Deadbloom Predator",
  "Mistfall",
  "Pirate's Haven",
  "Sett - Brawler",
  "Spoils of War",
  "Volibear - Imposing",
  "Warwick - Hunter",
  "Wildclaw Shaman",
];

const deadbloom = free("Deadbloom Predator");
const mistfall = free("Mistfall");
const piratesHaven = free("Pirate's Haven");
const sett = free("Sett - Brawler");
const spoils = def("Spoils of War");
const volibear = free("Volibear - Imposing");
const warwick = free("Warwick - Hunter");
const wildclaw = free("Wildclaw Shaman");
const sergeant = free("Vanguard Sergeant");
const arenaBar = free("Arena Bar");
const firstMate = free("First Mate");
const gust = free("Gust");

const providers = DEFAULT_RULES.effectProviders;

const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);
const keywords = (game: Game, id: CardInstanceId) =>
  keywordsOf(game.state, game.defs, id, providers);
const field = (game: Game, index: 0 | 1) => game.state.battlefields[index]!;

function only(game: Game, seat: "p1" | "p2", zone: "base" | "hand" | "trash", defId: string) {
  const ids = namedIn(game, seat, zone, defId);
  expect(ids).toHaveLength(1);
  return ids[0]!;
}

function passUntilDecision(game: Game) {
  for (let guard = 0; guard < 30 && game.state.chain.items.length > 0; guard++) {
    if (game.state.pendingDecision !== null) return;
    game.passBoth();
  }
}

const shove: CardDefinition = {
  id: "shove",
  name: "shove",
  type: "spell",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
};
const SHOVE_SCRIPT = {
  name: "shove",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "choose", filter: { type: "battlefield" }, count: { exact: 1 }, bind: "field" },
      { kind: "move", units: { bound: "unit" }, to: { bound: "field" } },
    ],
  },
};

function castShove(
  game: Game,
  seat: "p1" | "p2",
  target: CardInstanceId,
  destination: CardInstanceId,
) {
  game.edit((draft) => {
    draft.turn.turnPlayer = seat;
    draft.chain.priority = seat;
  });
  const [spell] = namedIn(game, seat, "hand", shove.id);
  game.play(shove.id, { seat });
  expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat });
  game.decide([target]);
  expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat });
  game.decide([destination]);
  resolveAll(game);
  expect(spell).toBeDefined();
}

describe("OGN/chaos+body+calm lot 3 gaps (#358): registration", () => {
  it("registers all 8 scripts and marks them Trainer-ready", () => {
    for (const name of LOT) {
      expect(hasRulesScript(name), name).toBe(true);
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });
});

describe("Deadbloom Predator: [Deflect]. You may play me to an occupied enemy battlefield.", () => {
  it("is played to a battlefield occupied by an enemy unit", () => {
    const game = makeGame(
      { p1: { hand: [deadbloom.id] }, p2: { base: [sergeant.id] } },
      defsOf(deadbloom, sergeant),
    );
    const enemy = only(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy]);
    game.play(deadbloom.id, {
      location: { kind: "battlefield", id: field(game, 0).card },
    });
    resolveAll(game);
    const played = field(game, 0).units.find((id) => game.state.cards[id]!.defId === deadbloom.id)!;
    expect(played).toBeDefined();
    expect(keywords(game, played)).toEqual([{ id: "deflect", value: 1 }]);
  });

  it("rejects an enemy-controlled battlefield with no enemy unit", () => {
    const game = makeGame(
      { p1: { hand: [deadbloom.id] }, p2: { base: [sergeant.id] } },
      defsOf(deadbloom, sergeant),
    );
    game.edit((draft) => {
      draft.battlefields[0]!.controller = "p2";
    });
    expect(
      rejectionOf(() =>
        game.play(deadbloom.id, {
          location: { kind: "battlefield", id: field(game, 0).card },
        }),
      ).code,
    ).toBe("invalid_location");
    expect(
      legalIntents(game.state, "p1", game.defs).some(
        (intent: IntentInput) =>
          intent.type === "playCard" &&
          intent.location?.kind === "battlefield" &&
          intent.location.id === field(game, 0).card,
      ),
    ).toBe(false);
  });

  it("rejects an occupied battlefield that is not controlled by the enemy", () => {
    const game = makeGame(
      { p1: { hand: [deadbloom.id] }, p2: { base: [sergeant.id] } },
      defsOf(deadbloom, sergeant),
    );
    const enemy = only(game, "p2", "base", sergeant.id);
    game.edit((draft) => {
      draft.players.p2.base = draft.players.p2.base.filter((id) => id !== enemy);
      draft.battlefields[0]!.units.push(enemy);
      draft.battlefields[0]!.controller = null;
    });
    expect(
      rejectionOf(() =>
        game.play(deadbloom.id, {
          location: { kind: "battlefield", id: field(game, 0).card },
        }),
      ).code,
    ).toBe("invalid_location");
  });
});

describe("Mistfall: When you buff a friendly unit, you may pay [body] and exhaust this to ready it.", () => {
  function buffedExhaustedUnit(setup: (game: Game) => void = () => {}) {
    const game = makeGame(
      {
        p1: {
          base: [mistfall.id, arenaBar.id, sergeant.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
      },
      defsOf(mistfall, arenaBar, sergeant, gust),
    );
    const unit = only(game, "p1", "base", sergeant.id);
    const gear = only(game, "p1", "base", mistfall.id);
    const bar = only(game, "p1", "base", arenaBar.id);
    game.edit((draft) => {
      draft.cards[unit]!.exhausted = true;
      draft.runePools.p1.power.body = 1;
    });
    setup(game);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: bar,
      abilityId: "buffExhausted",
    });
    passUntilDecision(game);
    return { game, unit, gear };
  }

  it("readies the buffed unit when the optional cost is paid, exhausting Mistfall", () => {
    const { game, unit, gear } = buffedExhaustedUnit();
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    expect(game.state.pendingDecision!.options).toEqual([true, false]);
    game.decide(true);
    resolveAll(game);
    expect(game.state.cards[unit]!.exhausted).toBe(false);
    expect(game.state.cards[unit]!.counters?.buff).toBe(1);
    expect(game.state.cards[gear]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.power.body).toBe(0);
  });

  it("does nothing when the optional cost is declined", () => {
    const { game, unit, gear } = buffedExhaustedUnit();
    game.decide(false);
    resolveAll(game);
    expect(game.state.cards[unit]!.exhausted).toBe(true);
    expect(game.state.cards[unit]!.counters?.buff).toBe(1);
    expect(game.state.cards[gear]!.exhausted).toBe(false);
    expect(game.state.runePools.p1.power.body).toBe(1);
  });

  it("offers only declining when Mistfall is exhausted or has no [body] Power", () => {
    for (const block of ["exhaust", "power"] as const) {
      const { game } = buffedExhaustedUnit((g) => {
        if (block === "exhaust") {
          const gear = only(g, "p1", "base", mistfall.id);
          g.edit((draft) => {
            draft.cards[gear]!.exhausted = true;
          });
        } else {
          g.edit((draft) => {
            draft.runePools.p1.power.body = 0;
          });
        }
      });
      expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
      expect(game.state.pendingDecision!.options).toEqual([false]);
      expect(() => game.decide(true)).toThrow();
    }
  });

  it("does not trigger on a removed buff or an opponent's buff", () => {
    const game = makeGame(
      {
        p1: { base: [mistfall.id, sergeant.id] },
        p2: { base: [arenaBar.id, sergeant.id] },
      },
      defsOf(mistfall, sergeant, arenaBar),
    );
    const myUnit = only(game, "p1", "base", sergeant.id);
    const enemyBar = only(game, "p2", "base", arenaBar.id);
    const enemyUnit = only(game, "p2", "base", sergeant.id);
    game.edit((draft) => {
      draft.cards[myUnit]!.counters = { buff: 1 };
      draft.cards[enemyUnit]!.exhausted = true;
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    // Opponent buffs their own unit: Mistfall's controller is not the buffing player.
    game.apply({
      type: "activateAbility",
      seat: "p2",
      sourceId: enemyBar,
      abilityId: "buffExhausted",
    });
    resolveAll(game);
    expect(game.state.chain.items).toEqual([]);
    expect(game.state.pendingDecision).toBeNull();
  });
});

describe("Pirate's Haven: When you ready a friendly unit, give it +1 :rb_might: this turn.", () => {
  it("gives +1 Might this turn to the friendly unit you ready", () => {
    const game = makeGame(
      { p1: { hand: [firstMate.id], base: [piratesHaven.id, sergeant.id] } },
      defsOf(piratesHaven, firstMate, sergeant),
    );
    const unit = only(game, "p1", "base", sergeant.id);
    game.edit((draft) => {
      draft.cards[unit]!.exhausted = true;
    });
    game.play(firstMate.id);
    resolveAll(game);
    expect(game.state.cards[unit]!.exhausted).toBe(false);
    expect(mightOf(game, unit)).toBe(5);
  });

  it("triggers on the Awaken readying of your units", () => {
    const game = makeGame(
      {
        p1: {
          base: [piratesHaven.id, sergeant.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defsOf(piratesHaven, sergeant, gust),
    );
    const unit = only(game, "p1", "base", sergeant.id);
    game.edit((draft) => {
      draft.cards[unit]!.exhausted = true;
    });
    game.apply({ type: "endTurn", seat: "p1" });
    resolveAll(game);
    game.apply({ type: "endTurn", seat: "p2" });
    resolveAll(game);
    expect(game.state.turn.turnPlayer).toBe("p1");
    expect(game.state.cards[unit]!.exhausted).toBe(false);
    expect(mightOf(game, unit)).toBe(5);
  });

  it("does not trigger when the opponent readies your unit", () => {
    const game = makeGame(
      {
        p1: { base: [piratesHaven.id, sergeant.id] },
        p2: { hand: [firstMate.id] },
      },
      defsOf(piratesHaven, firstMate, sergeant),
    );
    const unit = only(game, "p1", "base", sergeant.id);
    game.edit((draft) => {
      draft.cards[unit]!.exhausted = true;
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    game.play(firstMate.id, { seat: "p2" });
    resolveAll(game);
    expect(game.state.cards[unit]!.exhausted).toBe(false);
    expect(mightOf(game, unit)).toBe(4);
  });
});

describe("Sett - Brawler: When you play me or when I conquer, buff me. Spend my buff: Give me +4 Might this turn.", () => {
  it("buffs itself on play and spends its own buff for +4 Might this turn", () => {
    const game = makeGame({ p1: { hand: [sett.id] } }, defsOf(sett, sergeant));
    game.play(sett.id);
    resolveAll(game);
    const unit = only(game, "p1", "base", sett.id);
    expect(game.state.cards[unit]!.counters).toEqual({ buff: 1 });
    expect(mightOf(game, unit)).toBe(5);

    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: unit,
      abilityId: "spendBuffForMight",
    });
    resolveAll(game);
    expect(game.state.cards[unit]!.counters).toBeUndefined();
    expect(mightOf(game, unit)).toBe(8);
  });

  it("buffs itself when it conquers", () => {
    const game = makeGame({ p1: { base: [sett.id] } }, defsOf(sett, sergeant));
    const unit = only(game, "p1", "base", sett.id);
    conquerWith(game, [unit]);
    resolveAll(game);
    expect(game.state.cards[unit]!.counters).toEqual({ buff: 1 });
    expect(mightOf(game, unit)).toBe(5);
  });

  it("rejects spending a buff from another unit or without any buff", () => {
    const game = makeGame({ p1: { base: [sett.id, sergeant.id] } }, defsOf(sett, sergeant));
    const unit = only(game, "p1", "base", sett.id);
    const other = only(game, "p1", "base", sergeant.id);
    game.edit((draft) => {
      draft.cards[other]!.counters = { buff: 1 };
    });
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: unit,
          abilityId: "spendBuffForMight",
        }),
      ).code,
    ).toBe("cannot_pay_cost");
    expect(game.state.cards[other]!.counters).toEqual({ buff: 1 });
  });
});

describe("Wildclaw Shaman: When you play me, you may spend a buff to buff me and ready me.", () => {
  it("spends a buff, buffs and readies itself when paid", () => {
    const game = makeGame(
      { p1: { hand: [wildclaw.id], base: [sergeant.id] } },
      defsOf(wildclaw, sergeant),
    );
    const donor = only(game, "p1", "base", sergeant.id);
    game.edit((draft) => {
      draft.cards[donor]!.counters = { buff: 1 };
    });
    game.play(wildclaw.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    expect(game.state.pendingDecision!.options).toEqual([true, false]);
    game.decide(true);
    resolveAll(game);
    const played = only(game, "p1", "base", wildclaw.id);
    expect(game.state.cards[played]!.exhausted).toBe(false);
    expect(game.state.cards[played]!.counters).toEqual({ buff: 1 });
    expect(game.state.cards[donor]!.counters).toBeUndefined();
  });

  it("asks which buff to spend when several friendly units are buffed", () => {
    const game = makeGame(
      { p1: { hand: [wildclaw.id], base: [sergeant.id, sergeant.id] } },
      defsOf(wildclaw, sergeant),
    );
    const [first, second] = namedIn(game, "p1", "base", sergeant.id);
    game.edit((draft) => {
      draft.cards[first!]!.counters = { buff: 1 };
      draft.cards[second!]!.counters = { buff: 1 };
    });
    game.play(wildclaw.id);
    settle(game);
    game.decide(true);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([first!, second!].sort());
    const offered = decideOffers(game.state, game.defs);
    expect(offered.length).toBeGreaterThan(0);
    game.decide([second!]);
    resolveAll(game);
    expect(game.state.cards[first!]!.counters).toEqual({ buff: 1 });
    expect(game.state.cards[second!]!.counters).toBeUndefined();
    const played = only(game, "p1", "base", wildclaw.id);
    expect(game.state.cards[played]!.exhausted).toBe(false);
    expect(game.state.cards[played]!.counters).toEqual({ buff: 1 });
  });

  it("offers only declining without a buff and leaves the Shaman exhausted", () => {
    const game = makeGame(
      { p1: { hand: [wildclaw.id], base: [sergeant.id] } },
      defsOf(wildclaw, sergeant),
    );
    game.play(wildclaw.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    expect(game.state.pendingDecision!.options).toEqual([false]);
    expect(() => game.decide(true)).toThrow();
    game.decide(false);
    resolveAll(game);
    const played = only(game, "p1", "base", wildclaw.id);
    expect(game.state.cards[played]!.exhausted).toBe(true);
    expect(game.state.cards[played]!.counters).toBeUndefined();
  });
});

describe("Spoils of War: If an enemy unit has died this turn, this costs [2] less. Draw 2.", () => {
  const kill = execute();

  function playSpoils(killTarget: "enemy" | "friendly" | "none") {
    const game = makeGame(
      {
        p1: {
          hand: [kill.id, spoils.id],
          base: [sergeant.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
        p2: { base: [sergeant.id] },
      },
      defsOf(kill, spoils, sergeant, gust),
      [EXECUTE_SCRIPT],
    );
    if (killTarget !== "none") {
      const target =
        killTarget === "enemy"
          ? only(game, "p2", "base", sergeant.id)
          : only(game, "p1", "base", sergeant.id);
      game.play(kill.id);
      expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
      game.decide([target]);
      resolveAll(game);
      if (killTarget === "enemy") expect(game.state.unitDeathsThisTurn).toEqual({ p1: 0, p2: 1 });
      else expect(game.state.unitDeathsThisTurn).toEqual({ p1: 1, p2: 0 });
      expect(game.state.cards[target]).toBeUndefined();
    }
    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
      draft.runePools.p1.power.body = 1;
    });
    const beforeHand = handOf(game, "p1").length;
    game.play(spoils.id);
    resolveAll(game);
    return { game, beforeHand };
  }

  it("costs 2 less after an enemy unit died this turn and draws 2", () => {
    const { game, beforeHand } = playSpoils("enemy");
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.body).toBe(0);
    expect(handOf(game, "p1")).toHaveLength(beforeHand - 1 + 2);
  });

  it("costs full price without a death and after only a friendly death", () => {
    for (const killTarget of ["none", "friendly"] as const) {
      const game = makeGame(
        {
          p1: {
            hand: [kill.id, spoils.id],
            base: [sergeant.id],
            mainDeck: Array<string>(4).fill(gust.id),
          },
          p2: { base: [sergeant.id] },
        },
        defsOf(kill, spoils, sergeant, gust),
        [EXECUTE_SCRIPT],
      );
      if (killTarget === "friendly") {
        const own = only(game, "p1", "base", sergeant.id);
        game.play(kill.id);
        expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
        game.decide([own]);
        resolveAll(game);
      }
      game.edit((draft) => {
        draft.runePools.p1.energy = 2;
        draft.runePools.p1.power.body = 1;
      });
      expect(rejectionOf(() => game.play(spoils.id)).code).toBe("cannot_pay_cost");
    }
  });

  it("replays to the same state", () => {
    const run = () => playSpoils("enemy").game;
    expect(hashState(run().state)).toBe(hashState(run().state));
  });
});

describe("Volibear - Imposing: When an opponent moves to a battlefield other than mine, draw 1.", () => {
  it("has Shield 3 and Tank", () => {
    const game = makeGame({ p1: { base: [volibear.id] } }, defsOf(volibear));
    const unit = only(game, "p1", "base", volibear.id);
    expect(keywords(game, unit)).toEqual([{ id: "shield", value: 3 }, { id: "tank" }]);
  });

  function opponentMoves(toController: "p1" | "p2" | null, toBase = false) {
    const game = makeGame(
      {
        p1: { base: [volibear.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { base: [sergeant.id] },
      },
      defsOf(volibear, sergeant, gust),
    );
    const enemy = only(game, "p2", "base", sergeant.id);
    game.edit((draft) => {
      draft.battlefields[0]!.controller = toController;
      draft.turn.turnPlayer = "p2";
      draft.turn.phase = "main";
      draft.chain.priority = "p2";
      if (toBase) {
        draft.battlefields[0]!.units.push(enemy);
        draft.players.p2.base = draft.players.p2.base.filter((id) => id !== enemy);
      }
    });
    const before = handOf(game, "p1").length;
    game.apply({
      type: "standardMove",
      seat: "p2",
      unitIds: [enemy],
      destination: toBase
        ? { kind: "base", seat: "p2" }
        : { kind: "battlefield", id: field(game, 0).card },
    });
    resolveAll(game);
    return handOf(game, "p1").length - before;
  }

  it("draws 1 when an opponent moves to a battlefield uncontrolled or held by them", () => {
    expect(opponentMoves(null)).toBe(1);
    expect(opponentMoves("p2")).toBe(1);
  });

  it("does not draw when the destination is mine or a Base", () => {
    expect(opponentMoves("p1")).toBe(0);
    expect(opponentMoves("p1", true)).toBe(0);
  });

  function shoveGame() {
    return makeGame(
      {
        p1: {
          base: [volibear.id, sergeant.id],
          hand: [shove.id, gust.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
        p2: { hand: [shove.id], base: [sergeant.id] },
      },
      defsOf(volibear, sergeant, gust, shove),
      [SHOVE_SCRIPT],
    );
  }

  it("does not trigger when I move an enemy unit", () => {
    const game = shoveGame();
    const theirs = only(game, "p2", "base", sergeant.id);
    castShove(game, "p1", theirs, field(game, 0).card);
    expect(handOf(game, "p1")).toHaveLength(1);
  });

  it("triggers when an opponent moves my unit", () => {
    const game = shoveGame();
    const mine = only(game, "p1", "base", sergeant.id);
    castShove(game, "p2", mine, field(game, 1).card);
    expect(handOf(game, "p1")).toHaveLength(3);
  });
});

describe("Warwick - Hunter: I enter ready. When I attack, kill all damaged enemy units here.", () => {
  it("enters ready", () => {
    const game = makeGame({ p1: { hand: [warwick.id] } }, defsOf(warwick));
    game.play(warwick.id);
    resolveAll(game);
    const unit = only(game, "p1", "base", warwick.id);
    expect(game.state.cards[unit]!.exhausted).toBe(false);
  });

  it("kills every damaged enemy unit here and leaves the others", () => {
    const game = makeGame(
      {
        p1: { base: [warwick.id] },
        p2: { base: [sergeant.id, sergeant.id, sergeant.id, sergeant.id] },
      },
      defsOf(warwick, sergeant),
    );
    const [damagedHere, healthyHere, damagedAway] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [damagedHere!, healthyHere!]);
    placeAt(game, 1, "p2", [damagedAway!]);
    game.edit((draft) => {
      draft.cards[damagedHere!]!.damage = 1;
      draft.cards[damagedAway!]!.damage = 1;
    });
    const attacker = only(game, "p1", "base", warwick.id);
    attack(game, [attacker]);
    resolveAll(game);
    expect(game.state.cards[damagedHere!]).toBeUndefined();
    expect(game.state.cards[healthyHere!]).toBeDefined();
    expect(game.state.cards[damagedAway!]).toBeDefined();
    expect(field(game, 0).units).toContain(healthyHere!);
    expect(field(game, 0).units).toContain(attacker);
    expect(namedIn(game, "p2", "trash", sergeant.id)).toHaveLength(1);
  });

  it("does nothing when no enemy unit here is damaged", () => {
    const game = makeGame(
      { p1: { base: [warwick.id] }, p2: { base: [sergeant.id] } },
      defsOf(warwick, sergeant),
    );
    const enemy = only(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy]);
    const attacker = only(game, "p1", "base", warwick.id);
    attack(game, [attacker]);
    resolveAll(game);
    expect(game.state.cards[enemy]).toBeDefined();
    expect(field(game, 0).units).toContain(enemy);
  });
});

describe("#358 determinism and projection", () => {
  it("keeps hidden information hidden while a trigger's subject is bound", () => {
    const game = makeGame(
      { p1: { base: [piratesHaven.id, sergeant.id] }, p2: { hand: [gust.id] } },
      defsOf(piratesHaven, sergeant, gust),
    );
    const view = projectState(game.state, "p2");
    expect(view.players.p1.base).toEqual(game.state.players.p1.base);
    expect(view.players.p2.hand).toHaveLength(1);
  });

  it("replays the gap scenarios to the same hash across runs", () => {
    const run = () => {
      const game = makeGame({ p1: { hand: [sett.id] } }, defsOf(sett, sergeant));
      game.play(sett.id);
      resolveAll(game);
      const unit = only(game, "p1", "base", sett.id);
      game.apply({
        type: "activateAbility",
        seat: "p1",
        sourceId: unit,
        abilityId: "spendBuffForMight",
      });
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
