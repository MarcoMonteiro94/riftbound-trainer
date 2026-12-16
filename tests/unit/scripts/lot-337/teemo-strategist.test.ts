import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { attack, defsOf, driveWith, free, makeGame, namedIn, placeAt, resolveAll } from "./helpers";

const strategist = free("Teemo - Strategist");
const hidden = free("Teemo - Scout");
const attacker = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(strategist, hidden, attacker, poro);

const DECK = [hidden.id, hidden.id, poro.id, poro.id, poro.id, attacker.id];

function playFromHiddenStage() {
  const game = makeGame(
    {
      p1: { hand: [strategist.id], mainDeck: DECK },
      p2: { base: [attacker.id] },
    },
    defs,
  );
  const [enemy] = namedIn(game, "p2", "base", attacker.id);
  placeAt(game, 0, "p2", [enemy!]);
  const field = game.state.battlefields[0]!.card;
  game.edit((draft) => {
    draft.battlefields[0]!.controller = "p1";
    draft.cards[field]!.controller = "p1";
    draft.runePools.p1.universal = 1;
  });
  const card = game.state.players.p1.hand[0]!;
  game.apply({ type: "hide", seat: "p1", cardId: card, battlefieldId: field });
  const facedown = game.state.battlefields[0]!.facedown!;
  game.edit((draft) => {
    draft.turn.number = 2;
  });
  return { game, enemy: enemy!, field, facedown };
}

describe("Teemo - Strategist: [Hidden]. When I defend or I'm played from [Hidden], reveal top 5 and deal 1 per Hidden card, then recycle them.", () => {
  it("is registered with Hidden, the defend trigger and the play-from-Hidden trigger", () => {
    expect(CARD_SCRIPTS["Teemo - Strategist"]!.keywords).toEqual([{ id: "hidden" }]);
    expect(CARD_SCRIPTS["Teemo - Strategist"]!.abilities).toMatchObject([
      {
        id: "onDefendRevealAndDamage",
        kind: "triggered",
        trigger: { event: "combatStarted", role: "defender", filter: { self: true } },
      },
      {
        id: "onPlayedFromHiddenRevealAndDamage",
        kind: "triggered",
        trigger: { event: "cardPlayed", filter: { self: true, playedFrom: "facedown" } },
      },
    ]);
  });

  it("when played from Hidden, deals 1 to an enemy unit here for each Hidden card among the top 5 and recycles them", () => {
    const { game, enemy, field, facedown } = playFromHiddenStage();
    game.apply({
      type: "playCard",
      seat: "p1",
      cardId: facedown,
      location: { kind: "battlefield", id: field },
    });
    driveWith(game, (decision) => {
      if (decision.kind === "orderItems") return decision.options as string[];
      if (decision.kind === "chooseObjects") return [enemy];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.cards[enemy]!.damage).toBe(2);
    expect(game.state.players.p1.trash).toHaveLength(0);
    expect(game.state.players.p1.mainDeck).toHaveLength(6);
    const deckDefs = game.state.players.p1.mainDeck.map((id) => game.state.cards[id]!.defId);
    // The 6th card moved to the top; the 5 revealed cards went to the bottom in owner order.
    expect(deckDefs).toEqual([attacker.id, hidden.id, hidden.id, poro.id, poro.id, poro.id]);
  });

  it("when defending, reveals the top 5 and deals 1 per Hidden card to the enemy unit here", () => {
    const game = makeGame(
      {
        p1: { base: [attacker.id] },
        p2: { base: [strategist.id], mainDeck: DECK },
      },
      defs,
    );
    const [attackerId] = namedIn(game, "p1", "base", attacker.id);
    const [teemoId] = namedIn(game, "p2", "base", strategist.id);
    placeAt(game, 0, "p2", [teemoId!]);
    attack(game, [attackerId!], 0);
    driveWith(game, (decision) => {
      if (decision.kind === "orderItems") return decision.options as string[];
      if (decision.kind === "chooseObjects") return [attackerId!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.cards[attackerId!]!.damage).toBe(2);
    expect(game.state.players.p2.mainDeck).toHaveLength(6);
    expect(game.state.players.p2.trash).toHaveLength(0);
  });

  it("offers only enemy units here as targets and does nothing without one", () => {
    const game = makeGame(
      {
        p1: { base: [attacker.id, attacker.id] },
        p2: { base: [strategist.id, poro.id], mainDeck: DECK },
      },
      defs,
    );
    const [attackerA, attackerB] = namedIn(game, "p1", "base", attacker.id);
    const [teemoId] = namedIn(game, "p2", "base", strategist.id);
    const [friendlyPoro] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p2", [teemoId!, friendlyPoro!]);
    attack(game, [attackerA!, attackerB!], 0);
    const decision = game.state.pendingDecision!;
    expect(decision).toMatchObject({ kind: "chooseObjects" });
    expect([...(decision.options as readonly string[])].sort()).toEqual(
      [attackerA!, attackerB!].sort(),
    );
    expect(decision.options).not.toContain(friendlyPoro);
  });

  it("leaves the chain without revealing when no enemy unit is here", () => {
    const game = makeGame(
      {
        p1: { hand: [strategist.id], mainDeck: DECK },
        p2: { base: [poro.id] },
      },
      defs,
    );
    const [poroId] = namedIn(game, "p2", "base", poro.id);
    const field = game.state.battlefields[0]!.card;
    game.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
      draft.cards[field]!.controller = "p1";
      draft.runePools.p1.universal = 1;
    });
    const card = game.state.players.p1.hand[0]!;
    game.apply({ type: "hide", seat: "p1", cardId: card, battlefieldId: field });
    const facedown = game.state.battlefields[0]!.facedown!;
    game.edit((draft) => {
      draft.turn.number = 2;
    });
    game.apply({
      type: "playCard",
      seat: "p1",
      cardId: facedown,
      location: { kind: "battlefield", id: field },
    });
    resolveAll(game);
    expect(
      game.state.battlefields[0]!.units.some((id) => game.state.cards[id]?.defId === strategist.id),
    ).toBe(true);
    // The top 5 stayed in the deck: no reveal/damage/recycle happened.
    expect(game.state.players.p1.mainDeck).toHaveLength(6);
    expect(game.state.cards[poroId!]!.damage).toBe(0);
  });
});
