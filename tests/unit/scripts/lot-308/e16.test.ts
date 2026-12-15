import { describe, expect, it } from "vitest";
import {
  assertConservation,
  DEFAULT_RULES,
  keywordsOf,
  moveCard,
  type CardInstanceId,
  type GameState,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  baseOf,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  resolveAll,
  settle,
  toTrash,
  type Game,
} from "./helpers";

const providers = DEFAULT_RULES.effectProviders;

/** Answers every pending decision with `pick`, passing Priority until the chain is empty. */
function drain(game: Game, pick: (decision: NonNullable<GameState["pendingDecision"]>) => unknown) {
  for (let guard = 0; guard < 80; guard += 1) {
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

function playFromHand(game: Game, cardId: CardInstanceId, seat: "p1" | "p2" = "p1") {
  return game.apply({ type: "playCard", seat, cardId });
}

function toField(game: Game, id: CardInstanceId, index = 0): CardInstanceId {
  let moved = id;
  game.edit((draft) => {
    moved = moveCard(draft, id, { zone: "battlefield", battlefield: index, slot: "units" });
  });
  return moved;
}

describe("E16 — playCardFrom (#308) and play-from-hand effects (#399)", () => {
  it("Fizz - Trickster: plays a cheap spell from trash ignoring Energy, pays Power and recycles it", () => {
    const fizz = free("Fizz - Trickster");
    const undying = def("Undying Loyalty");
    const cheap = def("Gust");
    const defs = defsOf(fizz, undying, cheap);
    const game = makeGame(
      { p1: { hand: [fizz.id, undying.id], mainDeck: [cheap.id, cheap.id] } },
      defs,
    );
    const spell = game.state.players.p1.hand[1]!;
    toTrash(game, spell, "p1");
    game.edit((draft) => {
      draft.runePools.p1.power.order = 1;
    });
    game.play(fizz.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    answer(game, true);
    drain(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.players.p1.trash).toEqual([]);
    expect(game.state.runePools.p1.power.order).toBe(0);
    expect(namedIn(game, "p1", "base", fizz.id)).toHaveLength(1);
    expect(
      game.state.players.p1.mainDeck.some((id) => game.state.cards[id]?.defId === undying.id),
    ).toBe(true);
    assertConservation(game.state);
  });

  it("Fizz - Trickster: declining leaves the spell in the trash", () => {
    const fizz = free("Fizz - Trickster");
    const undying = free("Undying Loyalty");
    const defs = defsOf(fizz, undying);
    const game = makeGame({ p1: { hand: [fizz.id, undying.id] } }, defs);
    const spell = game.state.players.p1.hand[1]!;
    toTrash(game, spell, "p1");
    game.play(fizz.id);
    settle(game);
    answer(game, false);
    resolveAll(game);
    expect(game.state.players.p1.trash).toHaveLength(1);
  });

  it("Glasc Mixologist: Deathknell lets you play a cheap unit from trash ignoring its cost", () => {
    const glasc = free("Glasc Mixologist");
    const poro = def("Daring Poro");
    const sergeant = def("Vanguard Sergeant");
    const blast = free("Blast of Power");
    const defs = defsOf(glasc, poro, sergeant, blast);
    const game = makeGame({ p1: { hand: [glasc.id, poro.id, sergeant.id, blast.id] } }, defs);
    const [glascId, poroId, sergeantId, blastId] = game.state.players.p1.hand;
    toTrash(game, poroId!, "p1");
    toTrash(game, sergeantId!, "p1");
    const target = toField(game, glascId!, 0);
    game.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
    });
    playFromHand(game, blastId!);
    void target;
    drain(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      if (decision.kind === "chooseObjects") {
        const options = optionsOf(game);
        return [options.find((id) => game.state.cards[id]?.defId === poro.id)!];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", sergeant.id)).toHaveLength(0);
    assertConservation(game.state);
  });

  it("Heedless Resurrection: kills a friendly unit and plays a unit no dearer than it, ignoring its cost", () => {
    const spell = free("Heedless Resurrection");
    const poro = def("Daring Poro");
    const sergeant = def("Vanguard Sergeant");
    const defs = defsOf(spell, poro, sergeant);
    const game = makeGame(
      { p1: { hand: [spell.id, poro.id, sergeant.id], base: [poro.id] } },
      defs,
    );
    const [spellId, cheapId, expensiveId] = game.state.players.p1.hand;
    toTrash(game, cheapId!, "p1");
    toTrash(game, expensiveId!, "p1");
    playFromHand(game, spellId!);
    drain(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        const options = optionsOf(game);
        const poroOption = options.find((id) => game.state.cards[id]?.defId === poro.id);
        expect(poroOption, "a Daring Poro is a legal choice").toBeDefined();
        expect(options.some((id) => game.state.cards[id]?.defId === sergeant.id)).toBe(false);
        return [poroOption!];
      }
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", sergeant.id)).toHaveLength(0);
  });

  it("Kai'Sa - Evolutionary: conquers and plays a spell cheaper than your points, then recycles it", () => {
    const kaisa = free("Kai'Sa - Evolutionary");
    const cheap = free("Confront");
    const costly = free("Firestorm");
    const defs = defsOf(kaisa, cheap, costly);
    const game = makeGame(
      {
        p1: { base: [kaisa.id], hand: [cheap.id, costly.id], mainDeck: [cheap.id] },
        p2: { mainDeck: [cheap.id] },
      },
      defs,
    );
    const cheapId = game.state.players.p1.hand[0]!;
    const costlyId = game.state.players.p1.hand[1]!;
    toTrash(game, cheapId, "p1");
    toTrash(game, costlyId, "p1");
    game.edit((draft) => {
      draft.players.p1.points = 5;
    });
    const [unit] = namedIn(game, "p1", "base", kaisa.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    game.apply({ type: "passFocus", seat: "p1" });
    game.apply({ type: "passFocus", seat: "p2" });
    drain(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      if (decision.kind === "chooseObjects") return [optionsOf(game)[0]!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "trash", cheap.id)).toHaveLength(0);
    expect(
      game.state.players.p1.mainDeck.some((id) => game.state.cards[id]?.defId === cheap.id),
    ).toBe(true);
    expect(game.state.players.p1.points).toBe(6);
  });

  it("Rumble - Hotheaded: Mechs have Assault and conquering recycles a unit to play a Mech reduced by its Might", () => {
    const rumble = free("Rumble - Hotheaded");
    const poro = free("Daring Poro");
    const mech = def("Carrion Dredger");
    const defs = defsOf(rumble, poro, mech);
    const game = makeGame(
      { p1: { base: [rumble.id, poro.id], hand: [mech.id] }, p2: { mainDeck: [poro.id] } },
      defs,
    );
    const [rumbleId, poroId] = baseOf(game, "p1");
    const mechId = game.state.players.p1.hand[0]!;
    toTrash(game, mechId, "p1");
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [rumbleId!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    game.apply({ type: "passFocus", seat: "p1" });
    game.apply({ type: "passFocus", seat: "p2" });
    drain(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      if (decision.kind === "chooseObjects") return [poroId!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    const [playedMech] = namedIn(game, "p1", "base", mech.id);
    expect(playedMech).toBeDefined();
    expect(keywordsOf(game.state, game.defs, playedMech!, providers)).toContainEqual({
      id: "assault",
      value: 1,
    });
    expect(game.state.cards[playedMech!]!.exhausted).toBe(true);
    expect(
      game.state.players.p1.mainDeck.some((id) => game.state.cards[id]?.defId === poro.id),
    ).toBe(true);
    assertConservation(game.state);
  });

  it("Soulgorger: plays a unit from trash ignoring Energy but still paying its Power cost", () => {
    const soul = free("Soulgorger");
    const matron = def("Spectral Matron");
    const defs = defsOf(soul, matron);
    const game = makeGame({ p1: { hand: [soul.id, matron.id] } }, defs);
    const unitId = game.state.players.p1.hand[1]!;
    toTrash(game, unitId, "p1");
    game.edit((draft) => {
      draft.runePools.p1.power.order = 2;
    });
    game.play(soul.id);
    settle(game);
    answer(game, true);
    drain(game, (decision) => {
      if (decision.kind === "yesNo") return false;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", matron.id)).toHaveLength(1);
    expect(game.state.runePools.p1.power.order).toBe(0);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("Spectral Matron: only a unit costing 3 and one Power or less may be played from trash", () => {
    const matron = free("Spectral Matron");
    const poro = def("Daring Poro");
    const sergeant = def("Vanguard Sergeant");
    const defs = defsOf(matron, poro, sergeant);
    const game = makeGame({ p1: { hand: [matron.id, sergeant.id, poro.id] } }, defs);
    const [matronId, serId] = game.state.players.p1.hand;
    toTrash(game, serId!, "p1");
    playFromHand(game, matronId!);
    settle(game);
    answer(game, true);
    drain(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "trash", sergeant.id)).toHaveLength(1);

    const game2 = makeGame({ p1: { hand: [matron.id, poro.id] } }, defs);
    const p2 = game2.state.players.p1.hand[1]!;
    toTrash(game2, p2, "p1");
    playFromHand(game2, game2.state.players.p1.hand[0]!);
    settle(game2);
    answer(game2, true);
    drain(game2, (decision) => {
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game2, "p1", "base", poro.id)).toHaveLength(1);
  });

  it("The Harrowing: plays a unit from trash ignoring its Energy cost", () => {
    const harrowing = free("The Harrowing");
    const sergeant = free("Vanguard Sergeant");
    const defs = defsOf(harrowing, sergeant);
    const game = makeGame({ p1: { hand: [harrowing.id, sergeant.id] } }, defs);
    const unitId = game.state.players.p1.hand[1]!;
    toTrash(game, unitId, "p1");
    game.play(harrowing.id);
    drain(game, (decision) => {
      if (decision.kind === "chooseObjects") return [optionsOf(game)[0]!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", sergeant.id)).toHaveLength(1);
  });

  it("Undying Loyalty: plays a unit costing 2 and one Power or less from trash ignoring its cost", () => {
    const loyalty = free("Undying Loyalty");
    const poro = free("Daring Poro");
    const sergeant = free("Vanguard Sergeant");
    const defs = defsOf(loyalty, poro, sergeant);
    const game = makeGame({ p1: { hand: [loyalty.id, poro.id, sergeant.id] } }, defs);
    const [loyaltyId, poroId, serId] = game.state.players.p1.hand;
    toTrash(game, poroId!, "p1");
    toTrash(game, serId!, "p1");
    playFromHand(game, loyaltyId!);
    drain(game, (decision) => {
      if (decision.kind === "chooseObjects") return [optionsOf(game)[0]!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", sergeant.id)).toHaveLength(0);
  });

  it("Undying Loyalty: costs 2 less when a cheap Bird, Cat, Dog or Poro is in your trash", () => {
    const loyalty = def("Undying Loyalty");
    const poro = def("Daring Poro");
    const defs = defsOf(loyalty, poro);
    const game = makeGame({ p1: { hand: [loyalty.id, poro.id] } }, defs);
    const [loyaltyId, poroId] = game.state.players.p1.hand;
    toTrash(game, poroId!, "p1");
    game.edit((draft) => {
      draft.runePools.p1.power.order = 1;
    });
    playFromHand(game, loyaltyId!);
    drain(game, (decision) => {
      if (decision.kind === "chooseObjects") return [optionsOf(game)[0]!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.order).toBe(0);
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
  });

  it("Cursed Sarcophagus: banishes all units from trash, and its activated ability plays one of them paying its cost", () => {
    const sarcophagus = free("Cursed Sarcophagus");
    const poro = def("Daring Poro");
    const spell = free("Confront");
    const defs = defsOf(sarcophagus, poro, spell);
    const game = makeGame({ p1: { hand: [sarcophagus.id, poro.id, spell.id] } }, defs);
    const [sarcId, poroId, spellId] = game.state.players.p1.hand;
    toTrash(game, poroId!, "p1");
    toTrash(game, spellId!, "p1");
    playFromHand(game, sarcId!);
    drain(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "banishment", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "banishment", spell.id)).toHaveLength(0);
    const [gear] = namedIn(game, "p1", "base", sarcophagus.id);
    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
      draft.cards[gear!]!.exhausted = false;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "playBanishedUnit",
    });
    drain(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      if (decision.kind === "chooseObjects") return [optionsOf(game)[0]!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.cards[gear!]!.exhausted).toBe(true);
    assertConservation(game.state);
  });

  it("Here to Help: may play a unit from hand to a controlled battlefield, reducing its cost by 3", () => {
    const help = free("Here to Help");
    const poro = free("Daring Poro");
    const sergeant = def("Vanguard Sergeant");
    const defs = defsOf(help, poro, sergeant);
    const game = makeGame({ p1: { hand: [help.id, sergeant.id], base: [poro.id] } }, defs);
    const [helpId, serId] = game.state.players.p1.hand;
    const [poroId] = baseOf(game, "p1");
    placeAt(game, 0, "p1", [poroId!]);
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
    });
    playFromHand(game, helpId!);
    drain(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      if (decision.kind === "chooseObjects") return [serId!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(
      game.state.battlefields[0]!.units.some((id) => game.state.cards[id]?.defId === sergeant.id),
    ).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(namedIn(game, "p1", "base", sergeant.id)).toHaveLength(0);
  });

  it("Here to Help: declining plays nothing and keeps the card in hand", () => {
    const help = free("Here to Help");
    const poro = free("Daring Poro");
    const sergeant = free("Vanguard Sergeant");
    const defs = defsOf(help, poro, sergeant);
    const game = makeGame({ p1: { hand: [help.id, sergeant.id], base: [poro.id] } }, defs);
    const [helpId, serId] = game.state.players.p1.hand;
    const [poroId] = baseOf(game, "p1");
    placeAt(game, 0, "p1", [poroId!]);
    playFromHand(game, helpId!);
    settle(game);
    answer(game, false);
    resolveAll(game);
    expect(game.state.players.p1.hand).toContain(serId);
    expect(namedIn(game, "p1", "base", sergeant.id)).toHaveLength(0);
  });

  it("Jax - Unrelenting: attaching an Equipment to it lets you pay 1 to draw 1", () => {
    const jax = free("Jax - Unrelenting");
    const armor = def("Cloth Armor");
    const gust = free("Gust");
    const defs = defsOf(jax, armor, gust);
    const game = makeGame({ p1: { base: [jax.id, armor.id], mainDeck: [gust.id] } }, defs);
    const [jaxId, armorId] = baseOf(game, "p1");
    game.edit((draft) => {
      draft.runePools.p1.power.mind = 1;
      draft.runePools.p1.energy = 1;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: armorId!,
      abilityId: "kw:equip:0",
    });
    drain(game, (decision) => {
      if (decision.kind === "chooseObjects") return [jaxId!];
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.cards[armorId!]!.attachedTo).toBe(jaxId);
    expect(game.state.players.p1.hand).toHaveLength(1);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(CARD_SCRIPTS["Jax - Unrelenting"]!.keywords).toEqual([{ id: "weaponmaster" }]);
  });

  it("Jax - Unrelenting: declining the attach trigger keeps the Energy and draws nothing", () => {
    const jax = free("Jax - Unrelenting");
    const armor = def("Cloth Armor");
    const gust = free("Gust");
    const defs = defsOf(jax, armor, gust);
    const game = makeGame({ p1: { base: [jax.id, armor.id], mainDeck: [gust.id] } }, defs);
    const [jaxId, armorId] = baseOf(game, "p1");
    game.edit((draft) => {
      draft.runePools.p1.power.mind = 1;
      draft.runePools.p1.energy = 1;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: armorId!,
      abilityId: "kw:equip:0",
    });
    drain(game, (decision) => {
      if (decision.kind === "chooseObjects") return [jaxId!];
      if (decision.kind === "yesNo") return false;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.cards[armorId!]!.attachedTo).toBe(jaxId);
    expect(game.state.players.p1.hand).toHaveLength(0);
    expect(game.state.runePools.p1.energy).toBe(1);
  });

  it("Flame Chompers: when discarded, may pay [fury] to play itself from the trash", () => {
    const chompers = free("Flame Chompers");
    const boon = free("Lunar Boon");
    const filler = free("Gust");
    const defs = defsOf(chompers, boon, filler);
    const game = makeGame(
      {
        p1: {
          hand: [boon.id, chompers.id, filler.id, filler.id],
          mainDeck: [filler.id, filler.id],
        },
      },
      defs,
    );
    const [boonId, chompersId, fillerId] = game.state.players.p1.hand;
    game.edit((draft) => {
      draft.runePools.p1.power.fury = 1;
    });
    playFromHand(game, boonId!);
    drain(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        const options = optionsOf(game);
        return options.includes(chompersId!) ? [chompersId!] : [fillerId!];
      }
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", chompers.id)).toHaveLength(1);
    expect(game.state.runePools.p1.power.fury).toBe(0);
    assertConservation(game.state);
  });

  it("Immortal Phoenix: when your spell kills a unit, may pay [1][fury] to play it from the trash", () => {
    const phoenix = free("Immortal Phoenix");
    const incinerate = free("Incinerate");
    const poro = free("Daring Poro");
    const defs = defsOf(phoenix, incinerate, poro);
    const game = makeGame(
      { p1: { hand: [incinerate.id, phoenix.id] }, p2: { base: [poro.id] } },
      defs,
    );
    const [incId, phoenixId] = game.state.players.p1.hand;
    toTrash(game, phoenixId!, "p1");
    const [victim] = baseOf(game, "p2");
    placeAt(game, 0, "p2", [victim!]);
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.fury = 1;
    });
    playFromHand(game, incId!);
    drain(game, (decision) => {
      if (decision.kind === "chooseObjects") return [victim!];
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.cards[victim!]).toBeUndefined();
    expect(namedIn(game, "p1", "base", phoenix.id)).toHaveLength(1);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.fury).toBe(0);
    expect(CARD_SCRIPTS["Immortal Phoenix"]!.keywords).toEqual([{ id: "assault", value: 2 }]);
    assertConservation(game.state);
  });
  it("Immortal Phoenix: triggers when a spell kills a unit by instruction too", () => {
    const phoenix = free("Immortal Phoenix");
    const blast = free("Blast of Power");
    const poro = free("Daring Poro");
    const defs = defsOf(phoenix, blast, poro);
    const game = makeGame({ p1: { hand: [blast.id, phoenix.id] }, p2: { base: [poro.id] } }, defs);
    const [blastId, phoenixId] = game.state.players.p1.hand;
    toTrash(game, phoenixId!, "p1");
    const [victim] = baseOf(game, "p2");
    placeAt(game, 0, "p2", [victim!]);
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.fury = 1;
    });
    playFromHand(game, blastId!);
    drain(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", phoenix.id)).toHaveLength(1);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.fury).toBe(0);
  });
});
