import { describe, expect, it } from "vitest";
import {
  assertConservation,
  DEFAULT_RULES,
  getMight,
  HIDDEN_DEF_ID,
  hashState,
  keywordsOf,
  legalIntents,
  moveCard,
  projectState,
  tokenDefinitionId,
  victoryScoreOf,
  type CardDefinition,
} from "@/lib/sim/engine";
import { cardRulesSupport, findCatalogCard } from "@/lib/sim/cards";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  type Game,
} from "./lot-330/helpers";

const ACCEPTANCE = [
  "Blue Sentinel",
  "Ivern - Green Father",
  "Endless Riches",
  "Baron Nashor",
  "Bandle Tree",
  "Aspirant's Climb",
  "Gutter Palace",
  "The Grand Plaza",
  "Hallowed Tomb",
] as const;

const gust = free("Gust");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const incinerate = free("Incinerate");

/** Answers every decision, accepts yesNo, picks the first object/location unless told. */
function drive(
  game: Game,
  pick: (options: readonly string[]) => readonly string[] = (options) => options.slice(0, 1),
) {
  driveWith(game, (decision) => {
    if (decision.kind === "yesNo") return true;
    if (decision.kind === "chooseObjects") {
      return pick(decision.options as readonly string[]);
    }
    if (decision.kind === "orderItems") return decision.options as string[];
    if (decision.kind === "chooseLocation") return (decision.options as string[])[0]!;
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

function holdNextTurn(game: Game, pick?: (options: readonly string[]) => readonly string[]) {
  game.apply({ type: "endTurn", seat: "p1" });
  drive(game, pick);
  game.apply({ type: "endTurn", seat: "p2" });
  drive(game, pick);
}

describe("E7 (#299): rule and game-state modifiers", () => {
  it("registers the nine acceptance cards and marks them rules-supported", () => {
    for (const name of ACCEPTANCE) {
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });

  it("Blue Sentinel: hold effects at its battlefield trigger an additional time", () => {
    const blue = free("Blue Sentinel");
    const grove = free("Grove of the God-Willow");
    const defs = defsOf(blue, grove, gust);
    const run = () => {
      const game = makeGame(
        {
          p1: { base: [blue.id], mainDeck: Array<string>(10).fill(gust.id) },
          p2: { mainDeck: Array<string>(10).fill(gust.id) },
        },
        defs,
      );
      becomeField(game, 0, "Grove of the God-Willow", "p1");
      const [blueId] = namedIn(game, "p1", "base", blue.id);
      placeAt(game, 0, "p1", [blueId!]);
      holdNextTurn(game);
      return game;
    };
    const game = run();
    // Grove's hold draws twice (2) and the normal Draw Phase draws 1.
    expect(game.state.players.p1.hand).toHaveLength(3);
    // Blue Sentinel's own "When I hold" delayed Add triggered twice.
    expect(game.state.runePools.p1.universal).toBe(2);
    expect(game.state.turn.phase).toBe("main");
    assertConservation(game.state);
    expect(hashState(game.state)).toBe(hashState(run().state));
  });

  it("additional triggers stay tied to the Blue Sentinel's battlefield", () => {
    const blue = free("Blue Sentinel");
    const grove = free("Grove of the God-Willow");
    const defs = defsOf(blue, grove, poro, gust);
    const game = makeGame(
      {
        p1: { base: [blue.id, poro.id], mainDeck: Array<string>(10).fill(gust.id) },
        p2: { mainDeck: Array<string>(10).fill(gust.id) },
      },
      defs,
    );
    becomeField(game, 0, "Grove of the God-Willow", "p1");
    const [poroId] = namedIn(game, "p1", "base", poro.id);
    placeAt(game, 0, "p1", [poroId!]); // Blue Sentinel stays in the Base, not "here".
    holdNextTurn(game);
    expect(game.state.players.p1.hand).toHaveLength(2);
    expect(game.state.runePools.p1.universal).toBe(0);
  });

  it("Ivern: holding may exhaust Ivern to replace the battlefield with Brush, keeping units and control", () => {
    const ivern = free("Ivern - Green Father");
    const grove = free("Grove of the God-Willow");
    const defs = defsOf(ivern, grove, poro, sergeant, gust);
    const game = makeGame(
      {
        p1: {
          legend: ivern.id,
          base: [poro.id, sergeant.id],
          mainDeck: Array<string>(8).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(8).fill(gust.id) },
      },
      defs,
    );
    becomeField(game, 0, "Grove of the God-Willow", "p1");
    const [ivernId] = namedIn(game, "p1", "legendZone", ivern.id);
    const [poroId] = namedIn(game, "p1", "base", poro.id);
    const [sergeantId] = namedIn(game, "p1", "base", sergeant.id);
    placeAt(game, 0, "p1", [poroId!, sergeantId!]);
    const oldField = game.state.battlefields[0]!.card;
    const poroBefore = getMight(game.state, game.defs, poroId!, DEFAULT_RULES.effectProviders);
    const sergeantBefore = getMight(
      game.state,
      game.defs,
      sergeantId!,
      DEFAULT_RULES.effectProviders,
    );
    holdNextTurn(game);
    const bf = game.state.battlefields[0]!;
    expect(game.state.cards[bf.card]!.defId).toBe(tokenDefinitionId("Brush"));
    expect(bf.controller).toBe("p1");
    expect(bf.units).toEqual([poroId, sergeantId]);
    expect(bf.replacedCard).toBe(oldField);
    expect(game.state.cards[oldField]).toBeDefined();
    expect(game.state.cards[ivernId!]!.exhausted).toBe(true);
    expect(game.state.scoredThisTurn.p1).toEqual([bf.card]);
    expect(game.state.scoredThisTurn.p1).not.toContain(oldField);
    expect(getMight(game.state, game.defs, poroId!, DEFAULT_RULES.effectProviders)).toBe(
      poroBefore + 1,
    );
    expect(getMight(game.state, game.defs, sergeantId!, DEFAULT_RULES.effectProviders)).toBe(
      sergeantBefore,
    );
    assertConservation(game.state);
  });

  it("Baron Nashor adds Baron Pit if absent and enters there; friendly others get +2 Might", () => {
    const baron = free("Baron Nashor");
    const defs = defsOf(baron, poro, sergeant, gust);
    const game = makeGame(
      {
        p1: { hand: [baron.id], base: [poro.id], mainDeck: Array<string>(8).fill(gust.id) },
        p2: { base: [sergeant.id], mainDeck: Array<string>(8).fill(gust.id) },
      },
      defs,
    );
    const [poroId] = namedIn(game, "p1", "base", poro.id);
    const [enemyId] = namedIn(game, "p2", "base", sergeant.id);
    const poroBefore = getMight(game.state, game.defs, poroId!, DEFAULT_RULES.effectProviders);
    const enemyBefore = getMight(game.state, game.defs, enemyId!, DEFAULT_RULES.effectProviders);
    game.play(baron.id, { location: { kind: "base" } });
    drive(game);
    expect(game.state.battlefields).toHaveLength(3);
    const pit = game.state.battlefields.find(
      (bf) => game.state.cards[bf.card]!.defId === tokenDefinitionId("Baron Pit"),
    );
    expect(pit).toBeDefined();
    const baronCard = Object.values(game.state.cards).find(
      (card) => card.defId === baron.id && !card.token,
    )!;
    expect(pit!.units).toContain(baronCard.id);
    expect(pit!.contestedBy).toBe("p1");
    expect(getMight(game.state, game.defs, poroId!, DEFAULT_RULES.effectProviders)).toBe(
      poroBefore + 2,
    );
    expect(getMight(game.state, game.defs, enemyId!, DEFAULT_RULES.effectProviders)).toBe(
      enemyBefore,
    );
    assertConservation(game.state);
  });

  it("addBattlefieldToken adds a Baron Pit once when ifAbsent is set", () => {
    const probe: CardDefinition = {
      id: "baron-probe",
      name: "Baron Probe",
      type: "spell",
      domains: ["fury"],
      energyCost: 0,
      powerCost: [],
      tags: [],
    };
    const probeScript = {
      name: "Baron Probe",
      abilities: [],
      effect: { kind: "addBattlefieldToken", token: "Baron Pit", ifAbsent: true },
    };
    const game = makeGame(
      { p1: { hand: [probe.id, probe.id], mainDeck: [gust.id] } },
      defsOf(probe, gust),
      [probeScript],
    );
    game.play(probe.id);
    drive(game);
    game.play(probe.id);
    drive(game);
    const pits = game.state.battlefields.filter(
      (bf) => game.state.cards[bf.card]!.defId === tokenDefinitionId("Baron Pit"),
    );
    expect(pits).toHaveLength(1);
    // A unit at another battlefield may Standard Move to Baron Pit from anywhere.
    const game2 = makeGame(
      {
        p1: { base: [poro.id], mainDeck: [gust.id] },
        p2: { mainDeck: [gust.id] },
      },
      defsOf(probe, poro, gust),
      [probeScript],
    );
    const pitCard = game2.state.battlefields[0]!.card;
    game2.edit((draft) => {
      draft.cards[pitCard]!.defId = tokenDefinitionId("Baron Pit");
    });
    const [mover] = namedIn(game2, "p1", "base", poro.id);
    placeAt(game2, 1, "p1", [mover!]);
    game2.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [mover!],
      destination: { kind: "battlefield", id: pitCard },
    });
    expect(game2.state.battlefields[0]!.units).toContain(mover);
    assertConservation(game.state);
  });

  it("Bandle Tree lets you hide an additional card at it (and not more)", () => {
    const bandle = free("Bandle Tree");
    const bush = free("Bushwhack");
    const defs = defsOf(bandle, bush, gust);
    const game = makeGame(
      {
        p1: { hand: [bush.id, bush.id, bush.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    becomeField(game, 0, "Bandle Tree", "p1");
    game.edit((draft) => {
      draft.runePools.p1.universal = 2;
    });
    const hand = namedIn(game, "p1", "hand", bush.id);
    const bf = game.state.battlefields[0]!.card;
    game.apply({ type: "hide", seat: "p1", cardId: hand[0]!, battlefieldId: bf });
    game.apply({ type: "hide", seat: "p1", cardId: hand[1]!, battlefieldId: bf });
    const field = game.state.battlefields[0]!;
    expect(field.facedown).not.toBeNull();
    expect(field.facedownExtra).toHaveLength(1);
    expect(
      rejectionOf(() =>
        game.apply({ type: "hide", seat: "p1", cardId: hand[2]!, battlefieldId: bf }),
      ).code,
    ).toBe("invalid_location");
    const opponent = projectState(game.state, "p2");
    expect(opponent.cards[opponent.battlefields[0]!.facedown!]!.defId).toBe(HIDDEN_DEF_ID);
    expect(opponent.cards[opponent.battlefields[0]!.facedownExtra![0]!]!.defId).toBe(HIDDEN_DEF_ID);
    expect(opponent.cards[hand[0]!]).toBeUndefined();
    expect(opponent.cards[hand[1]!]).toBeUndefined();
    const own = projectState(game.state, "p1");
    expect(own.cards[own.battlefields[0]!.facedown!]!.defId).toBe(bush.id);
    assertConservation(game.state);
  });

  it("Aspirant's Climb increases the Victory Score by 1", () => {
    const climb = free("Aspirant's Climb");
    const defs = defsOf(climb, gust);
    const game = makeGame(
      {
        p1: { mainDeck: Array<string>(6).fill(gust.id) },
        p2: { mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    becomeField(game, 0, "Aspirant's Climb", "p1");
    expect(victoryScoreOf(game.state, game.defs)).toBe(9);
    game.edit((draft) => {
      draft.players.p1.points = 8;
    });
    game.apply({ type: "endTurn", seat: "p1" });
    drive(game);
    expect(game.state.status.kind).toBe("playing");
    game.edit((draft) => {
      draft.players.p1.points = 9;
    });
    game.apply({ type: "endTurn", seat: "p2" });
    drive(game);
    expect(game.state.status).toMatchObject({ kind: "finished", winner: "p1", reason: "victory" });
  });

  it("Endless Riches: play banishes hand and trash, burns 7, skips the Draw Phase and plays from trash", () => {
    const riches = free("Endless Riches");
    const defs = defsOf(riches, poro, gust);
    const game = makeGame(
      {
        p1: {
          hand: [riches.id, poro.id, poro.id],
          mainDeck: Array<string>(12).fill(poro.id),
        },
        p2: { mainDeck: Array<string>(12).fill(poro.id) },
      },
      defs,
    );
    game.play(riches.id);
    drive(game);
    expect(namedIn(game, "p1", "base", riches.id)).toHaveLength(1);
    expect(game.state.players.p1.hand).toHaveLength(0);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(7);
    expect(namedIn(game, "p1", "banishment", poro.id)).toHaveLength(2);
    assertConservation(game.state);

    game.apply({ type: "endTurn", seat: "p1" });
    drive(game);
    const events = game.apply({ type: "endTurn", seat: "p2" }).events;
    drive(game);
    expect(game.state.turn.turnPlayer).toBe("p1");
    expect(game.state.turn.phase).toBe("main");
    expect(events.some((event) => event.kind === "phaseStarted" && event.phase === "draw")).toBe(
      false,
    );
    expect(game.state.turn.turnPlayer).toBe("p1");
    expect(game.state.players.p1.hand).toHaveLength(0);

    const playable = legalIntents(game.state, "p1", game.defs).find(
      (intent) =>
        intent.type === "playCard" &&
        intent.cardId !== undefined &&
        game.state.players.p1.trash.some((id) => String(id) === String(intent.cardId)),
    );
    expect(playable).toBeDefined();
    game.apply(playable!);
    drive(game);
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
    assertConservation(game.state);
  });

  it("Endless Riches: cards that would go to your trash from elsewhere are banished instead", () => {
    const riches = free("Endless Riches");
    const defs = defsOf(riches, poro, incinerate, gust);
    const game = makeGame(
      {
        p1: { base: [riches.id, poro.id], hand: [incinerate.id], mainDeck: [gust.id] },
        p2: { mainDeck: [gust.id] },
      },
      defs,
    );
    const [poroId] = namedIn(game, "p1", "base", poro.id);
    placeAt(game, 0, "p1", [poroId!]);
    game.play(incinerate.id);
    drive(game, (options) => {
      expect(options).toContain(poroId!);
      return [poroId!];
    });
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "banishment", poro.id)).toHaveLength(1);
    assertConservation(game.state);
  });

  it("Gutter Palace: wins at the start of your Beginning Phase with exactly 4 cards in hand and 4 units at battlefields", () => {
    const palace = free("Gutter Palace");
    const defs = defsOf(palace, poro, gust);
    const game = makeGame(
      {
        p1: {
          base: [palace.id, poro.id, poro.id, poro.id, poro.id],
          hand: [poro.id, poro.id, poro.id, poro.id],
          mainDeck: Array<string>(6).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    const baseUnits = namedIn(game, "p1", "base", poro.id);
    placeAt(game, 0, "p1", baseUnits.slice(0, 2));
    placeAt(game, 1, "p1", baseUnits.slice(2, 4));
    holdNextTurn(game);
    expect(game.state.status).toMatchObject({ kind: "finished", winner: "p1", reason: "victory" });
  });

  it("Gutter Palace does not win with the wrong hand size or unit count", () => {
    const palace = free("Gutter Palace");
    const defs = defsOf(palace, poro, gust);
    const game = makeGame(
      {
        p1: {
          base: [palace.id, poro.id, poro.id, poro.id],
          hand: [poro.id, poro.id, poro.id, poro.id],
          mainDeck: Array<string>(6).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    const baseUnits = namedIn(game, "p1", "base", poro.id);
    placeAt(game, 0, "p1", baseUnits.slice(0, 2));
    placeAt(game, 1, "p1", baseUnits.slice(2, 3));
    holdNextTurn(game);
    expect(game.state.status.kind).toBe("playing");
  });

  it("Gutter Palace activated ability discards 1, exhausts and plays a Deflect Bird token", () => {
    const palace = free("Gutter Palace");
    const defs = defsOf(palace, poro, gust);
    const game = makeGame(
      { p1: { base: [palace.id], hand: [poro.id], mainDeck: [gust.id] } },
      defs,
    );
    const [palaceId] = namedIn(game, "p1", "base", palace.id);
    const [discard] = namedIn(game, "p1", "hand", poro.id);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: palaceId!,
      abilityId: "discardPlayBird",
    });
    drive(game, (options) => {
      expect(options).toEqual([discard!]);
      return [discard!];
    });
    expect(game.state.cards[palaceId!]!.exhausted).toBe(true);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(1);
    const bird = Object.values(game.state.cards).find(
      (card) => card.defId === tokenDefinitionId("Bird"),
    );
    expect(bird).toBeDefined();
    expect(game.state.players.p1.base).toContain(bird!.id);
    expect(
      keywordsOf(game.state, game.defs, bird!.id, DEFAULT_RULES.effectProviders).some(
        (keyword) => keyword.id === "deflect",
      ),
    ).toBe(true);
    assertConservation(game.state);
  });

  it("The Grand Plaza: wins when you hold it with 7+ friendly units there", () => {
    const plaza = free("The Grand Plaza");
    const defs = defsOf(plaza, poro, gust);
    const game = makeGame(
      {
        p1: { base: Array<string>(7).fill(poro.id), mainDeck: Array<string>(6).fill(gust.id) },
        p2: { mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    becomeField(game, 0, "The Grand Plaza", "p1");
    placeAt(game, 0, "p1", namedIn(game, "p1", "base", poro.id));
    holdNextTurn(game);
    expect(game.state.status).toMatchObject({ kind: "finished", winner: "p1", reason: "victory" });
  });

  it("The Grand Plaza does not win with fewer than 7 units there", () => {
    const plaza = free("The Grand Plaza");
    const defs = defsOf(plaza, poro, gust);
    const game = makeGame(
      {
        p1: { base: Array<string>(6).fill(poro.id), mainDeck: Array<string>(6).fill(gust.id) },
        p2: { mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    becomeField(game, 0, "The Grand Plaza", "p1");
    placeAt(game, 0, "p1", namedIn(game, "p1", "base", poro.id));
    holdNextTurn(game);
    expect(game.state.status.kind).toBe("playing");
  });

  it("Hallowed Tomb: holding may return the Chosen Champion from the trash to an empty Champion Zone", () => {
    const tomb = free("Hallowed Tomb");
    const hero = free("Vanguard Sergeant");
    const defs = defsOf(tomb, hero, poro, gust);
    const game = makeGame(
      {
        p1: {
          champion: hero.id,
          base: [poro.id],
          mainDeck: Array<string>(6).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    becomeField(game, 0, "Hallowed Tomb", "p1");
    const championId = game.state.players.p1.championZone.find(
      (id) => game.state.cards[id]!.defId === hero.id,
    )!;
    const [poroId] = namedIn(game, "p1", "base", poro.id);
    placeAt(game, 0, "p1", [poroId!]);
    let trashed = championId!;
    game.edit((draft) => {
      trashed = moveCard(draft, championId!, { zone: "trash", seat: "p1" });
    });
    expect(game.state.players.p1.championZone).toHaveLength(0);
    expect(game.state.cards[trashed]!.chosenChampion).toBe(true);
    holdNextTurn(game);
    const returned = game.state.players.p1.championZone.filter(
      (id) => game.state.cards[id]!.defId === hero.id,
    );
    expect(returned).toHaveLength(1);
    expect(game.state.cards[returned[0]!]!.chosenChampion).toBe(true);
    expect(namedIn(game, "p1", "trash", hero.id)).toHaveLength(0);
    assertConservation(game.state);
  });
});
