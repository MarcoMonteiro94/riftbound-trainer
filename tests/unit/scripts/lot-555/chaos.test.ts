import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, hasKeyword } from "@/lib/sim/engine";
import {
  attack,
  cast,
  defsOf,
  def,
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

function endTurn(game: Game) {
  game.apply({ type: "endTurn", seat: game.state.turn.turnPlayer });
  settle(game);
}

describe("RAD lot 3 — Chaos", () => {
  it("Reckless Innovator: becoming exhausted lets it make Gold or pay chaos to draw", () => {
    const reckless = free("Reckless Innovator");
    const defs = defsOf(reckless);
    const game = makeGame({ p1: { base: [reckless.id] } }, defs);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [namedIn(game, "p1", "base", reckless.id)[0]!],
      destination: { kind: "battlefield", id: field(game, 0).card },
    });
    driveWith(game, (decision) => {
      if (decision.kind === "chooseMode") return ["0"];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", "token:Gold")).toHaveLength(1);
    expect(game.state.cards[namedIn(game, "p1", "base", "token:Gold")[0]!]!.exhausted).toBe(true);
  });

  it("An Offer You Can't Refuse: kills a gear and its controller plays an exhausted Gold", () => {
    const offer = free("An Offer You Can't Refuse");
    const gear = free("Long Sword");
    const defs = defsOf(offer, gear);
    const game = makeGame({ p1: { hand: [offer.id] }, p2: { base: [gear.id] } }, defs);
    const [target] = namedIn(game, "p2", "base", gear.id);
    cast(game, offer.id, [[target!]]);
    expect(namedIn(game, "p2", "trash", gear.id)).toHaveLength(1);
    const gold = namedIn(game, "p2", "base", "token:Gold");
    expect(gold).toHaveLength(1);
    expect(game.state.cards[gold[0]!]!.exhausted).toBe(true);
  });

  it("Satchel Charge: moves a friendly unit and plays a Bomb on a chosen battlefield", () => {
    const satchel = free("Satchel Charge");
    const unit = free("Vanguard Sergeant");
    const defs = defsOf(satchel, unit);
    const game = makeGame({ p1: { hand: [satchel.id], base: [unit.id] } }, defs);
    const [unitId] = namedIn(game, "p1", "base", unit.id);
    const battlefield = field(game, 1).card;
    game.play(satchel.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        const opts = decision.options as readonly string[];
        if (opts.includes(unitId!)) return [unitId!];
        if (opts.includes(battlefield)) return [battlefield];
      }
      if (decision.kind === "chooseLocation") return String(battlefield);
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(field(game, 1).units).toContain(unitId);
    expect(field(game, 1).gear.map((id) => game.state.cards[id]!.defId)).toContain("token:Bomb");
  });

  it("Angler Wyrm: opponent must move a unit they control to its battlefield", () => {
    const wyrm = free("Angler Wyrm");
    const enemy = free("Vanguard Sergeant");
    const defs = defsOf(wyrm, enemy);
    const game = makeGame({ p1: { base: [wyrm.id] }, p2: { base: [enemy.id] } }, defs);
    const [wyrmId] = namedIn(game, "p1", "base", wyrm.id);
    const [enemyId] = namedIn(game, "p2", "base", enemy.id);
    placeAt(game, 0, "p1", [wyrmId!]);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: wyrmId!,
      abilityId: "exhaustChooseOpponentMoveUnit",
    });
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [enemyId!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(field(game, 0).units).toContain(enemyId);
  });

  it("Bushwhack Trap: allows hiding an additional card at its battlefield", () => {
    const trap = free("Bushwhack Trap");
    const hidden = free("Gutter Guardian");
    const defs = defsOf(trap, hidden);
    const game = makeGame({ p1: { hand: [hidden.id, hidden.id], base: [trap.id] } }, defs);
    const [trapId] = namedIn(game, "p1", "base", trap.id);
    const hiddenIds = namedIn(game, "p1", "hand", hidden.id);
    placeAt(game, 0, "p1", [trapId!]);
    game.edit((draft) => {
      draft.battlefields[0]!.units = draft.battlefields[0]!.units.filter((id) => id !== trapId);
      draft.battlefields[0]!.gear.push(trapId!);
      draft.runePools.p1.universal = 2;
    });
    game.apply({
      type: "hide",
      seat: "p1",
      cardId: hiddenIds[0]!,
      battlefieldId: field(game, 0).card,
    });
    game.apply({
      type: "hide",
      seat: "p1",
      cardId: hiddenIds[1]!,
      battlefieldId: field(game, 0).card,
    });
    expect(field(game, 0).facedown).not.toBeNull();
    expect(field(game, 0).facedownExtra).toHaveLength(1);
  });

  it("The Good Stuff: discarding 1 then drawing 3", () => {
    const stuff = free("The Good Stuff");
    const filler = free("Vanguard Sergeant");
    const defs = defsOf(stuff, filler);
    const game = makeGame(
      {
        p1: { hand: [stuff.id, filler.id], mainDeck: [filler.id, filler.id, filler.id] },
      },
      defs,
    );
    const [fillerId] = namedIn(game, "p1", "hand", filler.id);
    game.play(stuff.id, { location: { kind: "battlefield", id: field(game, 0).card } });
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [fillerId!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "hand", filler.id)).toHaveLength(3);
  });

  it("Disposal Expert enters ready only when no other friendly unit is controlled", () => {
    const expert = free("Disposal Expert");
    const other = free("Vanguard Sergeant");
    const defs = defsOf(expert, other);
    const alone = makeGame({ p1: { hand: [expert.id] } }, defs);
    alone.play(expert.id);
    resolveAll(alone);
    expect(namedIn(alone, "p1", "base", expert.id)).toHaveLength(1);
    expect(alone.state.cards[namedIn(alone, "p1", "base", expert.id)[0]!]!.exhausted).toBe(false);

    const withOther = makeGame({ p1: { hand: [expert.id], base: [other.id] } }, defs);
    withOther.play(expert.id);
    resolveAll(withOther);
    expect(withOther.state.cards[namedIn(withOther, "p1", "base", expert.id)[0]!]!.exhausted).toBe(
      true,
    );
  });

  it("Evelynn - In Control: scores an extra point when holding with a facedown card here", () => {
    const evelynn = free("Evelynn - In Control");
    const hidden = free("Gutter Guardian");
    const defs = defsOf(evelynn, hidden);
    const game = makeGame(
      {
        p1: { base: [evelynn.id], hand: [hidden.id], mainDeck: Array(10).fill(evelynn.id) },
        p2: { mainDeck: Array(10).fill(evelynn.id) },
      },
      defs,
    );
    const [evelynnId] = namedIn(game, "p1", "base", evelynn.id);
    const [hiddenId] = namedIn(game, "p1", "hand", hidden.id);
    placeAt(game, 0, "p1", [evelynnId!]);
    game.edit((draft) => {
      draft.runePools.p1.universal = 1;
    });
    game.apply({
      type: "hide",
      seat: "p1",
      cardId: hiddenId!,
      battlefieldId: field(game, 0).card,
    });
    const before = game.state.players.p1.points;
    endTurn(game);
    endTurn(game);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [decision.options[0] as string];
      if (decision.kind === "yesNo") return true;
      return true;
    });
    expect(game.state.players.p1.points).toBeGreaterThanOrEqual(before + 2);
  });

  it("Siren of the Shallows has Disarm and Ganking", () => {
    const siren = free("Siren of the Shallows");
    const game = makeGame({ p1: { base: [siren.id] } }, defsOf(siren));
    const [sirenId] = namedIn(game, "p1", "base", siren.id);
    expect(hasKeyword(game.state, game.defs, sirenId!, "disarm", providers)).toBe(true);
    expect(hasKeyword(game.state, game.defs, sirenId!, "ganking", providers)).toBe(true);
  });

  it("Bedeviling Stranger: returns an enemy unit from a battlefield with 4+ units", () => {
    const stranger = free("Bedeviling Stranger");
    const unit = free("Vanguard Sergeant");
    const defs = defsOf(stranger, unit);
    const game = makeGame(
      {
        p1: { hand: [stranger.id] },
        p2: { base: [unit.id, unit.id, unit.id, unit.id] },
      },
      defs,
    );
    const enemies = namedIn(game, "p2", "base", unit.id);
    placeAt(game, 0, "p2", enemies);
    const target = enemies[0];
    // The four units are on battlefield 0 already.
    game.play(stranger.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        const opts = decision.options as readonly string[];
        if (opts.includes(field(game, 0).card)) return [field(game, 0).card];
        return [target!];
      }
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(field(game, 0).units).toHaveLength(3);
    expect(namedIn(game, "p2", "hand", unit.id)).toHaveLength(1);
  });

  it("Demon Shade moves a friendly unit to an open battlefield", () => {
    const shade = free("Demon Shade");
    const unit = free("Vanguard Sergeant");
    const defs = defsOf(shade, unit);
    const game = makeGame({ p1: { hand: [shade.id], base: [unit.id] } }, defs);
    const [unitId] = namedIn(game, "p1", "base", unit.id);
    game.play(shade.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [unitId!];
      if (decision.kind === "chooseMode") return ["0"];
      if (decision.kind === "chooseLocation") return String(field(game, 0).card);
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(field(game, 0).units).toContain(unitId);
  });

  it("Demon Shade grants Ganking when there are no open battlefields", () => {
    const shade = free("Demon Shade");
    const unit = free("Vanguard Sergeant");
    const defs = defsOf(shade, unit);
    const game = makeGame({ p1: { hand: [shade.id], base: [unit.id] } }, defs);
    const [unitId] = namedIn(game, "p1", "base", unit.id);
    game.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
      draft.battlefields[0]!.units.push(unitId!);
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== unitId);
      draft.battlefields[1]!.controller = "p2";
    });
    game.play(shade.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [unitId!];
      if (decision.kind === "chooseMode") return ["1"];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(hasKeyword(game.state, game.defs, unitId!, "ganking", providers)).toBe(true);
  });

  it("Momentary Companion gives itself Temporary when played on an opponent's turn", () => {
    const companion = free("Momentary Companion");
    const defs = defsOf(companion);
    const game = makeGame({ p1: { hand: [companion.id] } }, defs);
    const [cardId] = namedIn(game, "p1", "hand", companion.id);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.turn.number = 2;
      draft.chain.priority = "p1";
      const bf = draft.battlefields[0]!;
      bf.controller = "p1";
      bf.facedown = cardId!;
      bf.hiddenOnTurn = 1;
      draft.players.p1.hand = draft.players.p1.hand.filter((id) => id !== cardId);
      draft.cards[cardId!]!.hiddenOnTurn = 1;
    });
    game.apply({ type: "playCard", seat: "p1", cardId: cardId! });
    resolveAll(game);
    const played = namedIn(game, "p1", "base", companion.id)[0]!;
    expect(hasKeyword(game.state, game.defs, played, "temporary", providers)).toBe(true);
  });

  it("The Waters' Wage: face down on your turn plays three ready Gold instead of one exhausted", () => {
    const wage = free("The Waters' Wage");
    const defs = defsOf(wage);
    const hand = makeGame({ p1: { hand: [wage.id] } }, defs);
    hand.play(wage.id);
    resolveAll(hand);
    const one = namedIn(hand, "p1", "base", "token:Gold");
    expect(one).toHaveLength(1);
    expect(hand.state.cards[one[0]!]!.exhausted).toBe(true);

    const facedown = makeGame({ p1: { hand: [wage.id] } }, defs);
    const [id] = namedIn(facedown, "p1", "hand", wage.id);
    facedown.edit((draft) => {
      draft.turn.number = 3;
      const bf = draft.battlefields[0]!;
      bf.controller = "p1";
      bf.facedown = id!;
      bf.hiddenOnTurn = 1;
      draft.players.p1.hand = draft.players.p1.hand.filter((card) => card !== id);
      draft.cards[id!]!.hiddenOnTurn = 1;
    });
    facedown.apply({ type: "playCard", seat: "p1", cardId: id! });
    resolveAll(facedown);
    const three = namedIn(facedown, "p1", "base", "token:Gold");
    expect(three).toHaveLength(3);
    for (const gold of three) expect(facedown.state.cards[gold]!.exhausted).toBe(false);
  });

  it("Gutter Guardian: showing off a Hidden card adds one rainbow", () => {
    const gutter = free("Gutter Guardian");
    const hidden = free("Demon Shade");
    const defs = defsOf(gutter, hidden);
    const game = makeGame({ p1: { hand: [gutter.id, hidden.id] } }, defs);
    game.play(gutter.id);
    driveWith(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      if (decision.kind === "chooseObjects") return [decision.options[0] as string];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.runePools.p1.universal).toBe(1);
  });

  it("Siren's Song: moves an enemy unit that moved this turn", () => {
    const song = free("Siren's Song");
    const enemy = free("Vanguard Sergeant");
    const defs = defsOf(song, enemy);
    const game = makeGame({ p1: { hand: [song.id] }, p2: { base: [enemy.id] } }, defs);
    const [enemyId] = namedIn(game, "p2", "base", enemy.id);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    game.apply({
      type: "standardMove",
      seat: "p2",
      unitIds: [enemyId!],
      destination: { kind: "battlefield", id: field(game, 0).card },
    });
    game.edit((draft) => {
      draft.turn.turnPlayer = "p1";
      draft.chain.priority = "p1";
    });
    game.play(song.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [enemyId!];
      if (decision.kind === "chooseLocation") return "base";
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.players.p2.base).toContain(enemyId);
  });

  it("Explosimian: holding plays three Bomb tokens on a single chosen battlefield", () => {
    const explosimian = free("Explosimian");
    const defs = defsOf(explosimian);
    const game = makeGame(
      {
        p1: { base: [explosimian.id], mainDeck: Array(10).fill(explosimian.id) },
        p2: { mainDeck: Array(10).fill(explosimian.id) },
      },
      defs,
    );
    const [id] = namedIn(game, "p1", "base", explosimian.id);
    placeAt(game, 0, "p1", [id!]);
    endTurn(game);
    endTurn(game);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [field(game, 1).card];
      if (decision.kind === "yesNo") return true;
      return true;
    });
    const bombs = field(game, 1).gear.filter(
      (gear) => game.state.cards[gear]!.defId === "token:Bomb",
    );
    expect(bombs).toHaveLength(3);
  });

  it("Lulu - Whimsical: moving lets another unit's base Might become 4 this turn", () => {
    const lulu = free("Lulu - Whimsical");
    const other = free("Vanguard Sergeant");
    const defs = defsOf(lulu, other);
    const game = makeGame({ p1: { base: [lulu.id, other.id] } }, defs);
    const [luluId] = namedIn(game, "p1", "base", lulu.id);
    const [otherId] = namedIn(game, "p1", "base", other.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [luluId!],
      destination: { kind: "battlefield", id: field(game, 0).card },
    });
    driveWith(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      if (decision.kind === "chooseObjects") return [otherId!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(mightOf(game, otherId!)).toBe(4);
  });

  it("Mechanical Bandit: draws the lowest-cost revealed card and recycles the rest", () => {
    const bandit = free("Mechanical Bandit");
    const poro = def("Daring Poro");
    const sergeant = def("Vanguard Sergeant");
    const defs = defsOf(bandit, poro, sergeant);
    const game = makeGame(
      {
        p1: { base: [bandit.id], mainDeck: [poro.id, poro.id, poro.id] },
        p2: { mainDeck: [poro.id, sergeant.id, sergeant.id] },
      },
      defs,
    );
    // Turn 1 -> p2; p2 draws Poro. Turn 2 -> p1 beginning: reveals Poro vs Sergeant.
    endTurn(game);
    driveWith(game, () => true);
    endTurn(game);
    driveWith(game, () => true);
    expect(namedIn(game, "p1", "hand", poro.id).length).toBeGreaterThanOrEqual(1);
    expect(namedIn(game, "p2", "hand", sergeant.id)).toHaveLength(0);
    expect(namedIn(game, "p2", "mainDeck", sergeant.id)).toHaveLength(2);
  });

  it("Pitiless Stalker: exhausts to stun an enemy unit", () => {
    const stalker = free("Pitiless Stalker");
    const enemy = free("Vanguard Sergeant");
    const defs = defsOf(stalker, enemy);
    const game = makeGame({ p1: { base: [stalker.id] }, p2: { base: [enemy.id] } }, defs);
    const [stalkerId] = namedIn(game, "p1", "base", stalker.id);
    const [enemyId] = namedIn(game, "p2", "base", enemy.id);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: stalkerId!,
      abilityId: "exhaustStunEnemy",
    });
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [enemyId!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.cards[enemyId!]!.stunned).toBe(true);
    expect(game.state.cards[stalkerId!]!.exhausted).toBe(true);
  });

  it("Riven - Deserter: another friendly unit becoming exhausted gives it +1 Might", () => {
    const riven = free("Riven - Deserter");
    const other = free("Vanguard Sergeant");
    const defs = defsOf(riven, other);
    const game = makeGame({ p1: { base: [riven.id, other.id] } }, defs);
    const [rivenId] = namedIn(game, "p1", "base", riven.id);
    const [otherId] = namedIn(game, "p1", "base", other.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [otherId!],
      destination: { kind: "battlefield", id: field(game, 0).card },
    });
    resolveAll(game);
    expect(mightOf(game, rivenId!)).toBe(6);
  });

  it("Suave Negotiator: you and the chosen opponent each draw 1", () => {
    const suave = free("Suave Negotiator");
    const card = free("Vanguard Sergeant");
    const defs = defsOf(suave, card);
    const game = makeGame(
      { p1: { hand: [suave.id], mainDeck: [card.id] }, p2: { mainDeck: [card.id] } },
      defs,
    );
    game.play(suave.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", card.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "hand", card.id)).toHaveLength(1);
  });

  it("Transpositionist: returns a friendly unit and may play a smaller unit from hand", () => {
    const tp = free("Transpositionist");
    const big = free("Vanguard Sergeant");
    const small = free("Daring Poro");
    const defs = defsOf(tp, big, small);
    const game = makeGame({ p1: { base: [tp.id, big.id], hand: [small.id] } }, defs);
    const [tpId] = namedIn(game, "p1", "base", tp.id);
    const [bigId] = namedIn(game, "p1", "base", big.id);
    setPool(game, 0, { chaos: 1 });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: tpId!,
      abilityId: "returnThenPlaySmaller",
    });
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        const opts = decision.options as readonly string[];
        if (opts.includes(bigId!)) return [bigId!];
        return [opts[0]!];
      }
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "hand", big.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", small.id)).toHaveLength(1);
  });

  it("Ziggs - Explosive: a replaced kill of the gear does not give the Might (359.3.e.14.b)", () => {
    const ziggs = free("Ziggs - Explosive");
    const gear = free("Long Sword");
    const attacker = free("Vanguard Sergeant");
    const savior = { ...free("Demacian Diplomat"), id: "gear-savior", name: "Gear Savior" };
    const defs = defsOf(ziggs, gear, attacker, savior);
    const saviorScript = {
      name: "Gear Savior",
      abilities: [
        {
          id: "gearSurvivesKill",
          kind: "replacement",
          event: "kill",
          filter: { type: "gear", controller: "friendly" },
          mode: "instead",
          replaceWith: [{ kind: "draw", amount: 0 }],
        },
      ],
    };
    const game = makeGame(
      {
        p1: { base: [attacker.id] },
        p2: { base: [ziggs.id, gear.id, savior.id] },
      },
      defs,
      [saviorScript],
    );
    const [ziggsId] = namedIn(game, "p2", "base", ziggs.id);
    const [attackerId] = namedIn(game, "p1", "base", attacker.id);
    placeAt(game, 0, "p2", [ziggsId!]);
    const before = mightOf(game, ziggsId!);
    attack(game, [attackerId!]);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        return [...(decision.options as readonly string[])];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p2", "base", gear.id)).toHaveLength(1);
    expect(mightOf(game, ziggsId!)).toBe(before);
  });

  it("Ziggs - Explosive: exhausts for energy to play a Bomb on a chosen battlefield", () => {
    const ziggs = free("Ziggs - Explosive");
    const defs = defsOf(ziggs);
    const game = makeGame({ p1: { base: [ziggs.id] } }, defs);
    const [ziggsId] = namedIn(game, "p1", "base", ziggs.id);
    setPool(game, 1);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: ziggsId!,
      abilityId: "exhaustPlayBomb",
    });
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [field(game, 1).card];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    const bomb = field(game, 1).gear.find((id) => game.state.cards[id]!.defId === "token:Bomb")!;
    expect(bomb).toBeDefined();
    expect(game.state.cards[bomb]!.exhausted).toBe(false);
    expect(hasKeyword(game.state, game.defs, bomb, "deploy", providers)).toBe(true);
    expect(hasKeyword(game.state, game.defs, bomb, "deathknell", providers)).toBe(true);
  });
});
