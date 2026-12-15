import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { HIDDEN_DEF_ID, moveCard, projectState, type CardInstanceId } from "@/lib/sim/engine";
import { stepSchema } from "@/lib/sim/scripts";
import {
  answer,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  resolveAll,
  settle,
  type Game,
} from "./lot-330/helpers";

const ashe = free("Ashe - Focused");
const decree = free("Decree of Strength");
const mindsplitter = free("Mindsplitter");
const sabotage = free("Sabotage");
const investigator = free("Insightful Investigator");
const scuttle = free("Scuttle Crab");
const boneSkewer = free("Bone Skewer");
const vengeance = free("Vengeance");
const sergeant = free("Vanguard Sergeant");
const researchers = free("Applied Researchers");
const filler = free("Gust");
const mindSpell = free("Clairvoyance");

const defs = defsOf(
  ashe,
  decree,
  mindsplitter,
  sabotage,
  investigator,
  scuttle,
  boneSkewer,
  vengeance,
  sergeant,
  researchers,
  filler,
  mindSpell,
);

function driveToDecision(game: Game) {
  const events: unknown[] = [];
  for (let guard = 0; guard < 40; guard += 1) {
    if (game.state.pendingDecision !== null) return events;
    if (game.state.chain.items.length === 0) return events;
    const seat = game.state.chain.priority;
    if (seat === null) throw new Error("No priority on the chain");
    events.push(...game.apply({ type: "passPriority", seat }).events);
  }
  throw new Error("The chain did not settle");
}

function newIdIn(
  game: Game,
  seat: "p1" | "p2",
  zone: "trash" | "banishment" | "hand",
  defId: string,
) {
  return namedIn(game, seat, zone, defId);
}

describe("E5 (#297): hidden information", () => {
  it("accepts the new DSL steps and registers the seven card scripts", () => {
    for (const step of [
      { kind: "choosePlayer", among: "opponent", bind: "opp" },
      { kind: "revealHand", who: { boundPlayer: { bound: "opp" } }, bind: "hand" },
      {
        kind: "chooseFromHand",
        who: { boundPlayer: { bound: "opp" } },
        filter: { in: { bound: "hand" } },
        count: { exact: 1 },
        bind: "chosen",
      },
      { kind: "seeFacedown", duration: "thisTurn" },
    ]) {
      expect(stepSchema.safeParse(step).success, JSON.stringify(step)).toBe(true);
    }
    expect(stepSchema.safeParse({ kind: "discard", target: { bound: "x" } }).success).toBe(true);
    expect(
      stepSchema.safeParse({ kind: "playCardFrom", from: "hand", actor: "opponent" }).success,
    ).toBe(true);
    for (const name of [
      "Ashe - Focused",
      "Decree of Strength",
      "Mindsplitter",
      "Sabotage",
      "Insightful Investigator",
      "Scuttle Crab",
      "Bone Skewer",
    ]) {
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
    }
  });

  it("choosePlayer among any asks a real choosePlayer decision and binds the seat", () => {
    const probe: CardDefinition = {
      id: "seat-probe",
      name: "Seat Probe",
      type: "spell",
      domains: ["fury"],
      energyCost: 0,
      powerCost: [],
      tags: [],
    };
    const probeScript = {
      name: "Seat Probe",
      abilities: [],
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choosePlayer", among: "any", bind: "who" },
          { kind: "revealHand", who: { boundPlayer: { bound: "who" } }, bind: "hand" },
        ],
      },
    };
    const game = makeGame(
      { p1: { hand: [probe.id] }, p2: { hand: [sergeant.id, researchers.id] } },
      defsOf(probe, sergeant, researchers, filler),
      [probeScript],
    );
    game.play(probe.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "choosePlayer",
      seat: "p1",
      options: ["p1", "p2"],
    });
    const chosen = game.decide("p2");
    expect(chosen.events.some((event) => event.kind === "decisionRequested")).toBe(false);
    settle(game);
    // The revealed hand is visible to both seats after the reveal.
    const view = projectState(game.state, "p1");
    const p2Hand = view.players.p2.hand;
    expect(p2Hand).toHaveLength(2);
    for (const id of p2Hand) expect(view.cards[id]?.defId).not.toBe(HIDDEN_DEF_ID);
  });

  it("never offers unrevealed cards from an opponent's hand", () => {
    const probe: CardDefinition = {
      id: "peek-probe",
      name: "Peek Probe",
      type: "spell",
      domains: ["fury"],
      energyCost: 0,
      powerCost: [],
      tags: [],
    };
    const probeScript = {
      name: "Peek Probe",
      abilities: [],
      effect: {
        kind: "chooseFromHand",
        who: "opponent",
        count: { exact: 1 },
        bind: "chosen",
      },
    };
    const game = makeGame(
      { p1: { hand: [probe.id] }, p2: { hand: [sergeant.id] } },
      defsOf(probe, sergeant, filler),
      [probeScript],
    );
    game.play(probe.id);
    resolveAll(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(namedIn(game, "p2", "hand", sergeant.id)).toHaveLength(1);
  });

  it("Ashe - Focused: reveals, banishes a chosen revealed card as a new object, and returns it when they hold", () => {
    const game = makeGame(
      {
        p1: { hand: [ashe.id], mainDeck: Array<string>(4).fill(filler.id) },
        p2: {
          hand: [sergeant.id, researchers.id],
          mainDeck: Array<string>(4).fill(filler.id),
        },
      },
      defs,
    );
    const p2Hand = [...game.state.players.p2.hand];
    const [sergeantId, researcherId] = p2Hand as [CardInstanceId, CardInstanceId];

    game.play(ashe.id);
    const revealEvents = driveToDecision(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([...p2Hand].sort());
    expect(revealEvents).toContainEqual({
      kind: "revealed",
      seat: "p2",
      cards: p2Hand,
      defIds: p2Hand.map((id) => game.state.cards[id]!.defId),
    });

    // The reveal marks every card in the hand as seen by the controller.
    const p1View = projectState(game.state, "p1");
    for (const id of p1View.players.p2.hand)
      expect(p1View.cards[id]?.defId).not.toBe(HIDDEN_DEF_ID);

    const applied = game.decide([sergeantId]);
    resolveAll(game);

    const banished = newIdIn(game, "p2", "banishment", sergeant.id);
    expect(banished).toHaveLength(1);
    expect(banished[0]).not.toBe(sergeantId);
    expect(applied.events).toContainEqual({
      kind: "banished",
      card: sergeantId,
      owner: "p2",
      banishedId: banished[0],
      by: "p1",
    });
    expect(game.state.cards[sergeantId]).toBeUndefined();
    expect(namedIn(game, "p2", "hand", sergeant.id)).toHaveLength(0);
    expect(namedIn(game, "p2", "hand", researchers.id)).toHaveLength(1);
    expect(game.state.players.p2.hand).not.toContain(sergeantId);

    // The source leaves the board; the delayed "when they hold" still returns the card.
    const asheOnBoard = namedIn(game, "p1", "base", ashe.id)[0]!;
    game.edit((draft) => {
      moveCard(draft, asheOnBoard, { zone: "trash", seat: "p1" });
      draft.battlefields[0]!.controller = "p2";
      draft.cards[draft.battlefields[0]!.card]!.controller = "p2";
      moveCard(
        draft,
        researcherId,
        { zone: "battlefield", battlefield: 0, slot: "units" },
        { controller: "p2" },
      );
    });
    game.apply({ type: "endTurn", seat: "p1" });
    resolveAll(game);
    expect(newIdIn(game, "p2", "banishment", sergeant.id)).toHaveLength(0);
    expect(namedIn(game, "p2", "hand", sergeant.id)).toHaveLength(1);
  });

  it("Decree of Strength: chooses only a Mind card from the revealed hand and recycles it as a new object", () => {
    const game = makeGame(
      {
        p1: { hand: [decree.id], mainDeck: Array<string>(4).fill(filler.id) },
        p2: {
          hand: [researchers.id, mindSpell.id, sergeant.id],
          mainDeck: Array<string>(4).fill(filler.id),
        },
      },
      defs,
    );
    const [mindId, otherMindId] = game.state.players.p2.hand as [
      CardInstanceId,
      CardInstanceId,
      CardInstanceId,
    ];
    game.play(decree.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([mindId, otherMindId].sort());
    game.decide([mindId]);
    resolveAll(game);
    expect(namedIn(game, "p2", "hand", researchers.id)).toHaveLength(0);
    expect(game.state.cards[mindId]).toBeUndefined();
    const deck = game.state.players.p2.mainDeck;
    const recycled = deck[deck.length - 1]!;
    expect(recycled).not.toBe(mindId);
    expect(game.state.cards[recycled]!.defId).toBe(researchers.id);
  });

  it("Decree of Strength: skips the recycle when there is no Mind card", () => {
    const game = makeGame(
      {
        p1: { hand: [decree.id], mainDeck: Array<string>(4).fill(filler.id) },
        p2: { hand: [sergeant.id], mainDeck: Array<string>(4).fill(filler.id) },
      },
      defs,
    );
    game.play(decree.id);
    resolveAll(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(namedIn(game, "p2", "hand", sergeant.id)).toHaveLength(1);
  });

  it("Mindsplitter: the chosen revealed card is discarded by its owner as a new object", () => {
    const game = makeGame(
      {
        p1: { hand: [mindsplitter.id], mainDeck: Array<string>(4).fill(filler.id) },
        p2: {
          hand: [sergeant.id, researchers.id],
          mainDeck: Array<string>(4).fill(filler.id),
        },
      },
      defs,
    );
    const [first, second] = game.state.players.p2.hand as [CardInstanceId, CardInstanceId];
    const firstDefId = game.state.cards[first]!.defId;
    game.play(mindsplitter.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([first, second].sort());
    const applied = game.decide([first]);
    resolveAll(game);
    const newTrashId = game.state.players.p2.trash[0]!;
    expect(applied.events).toContainEqual({
      kind: "discarded",
      seat: "p2",
      cards: [newTrashId],
      random: false,
    });
    expect(newTrashId).not.toBe(first);
    expect(game.state.cards[first]).toBeUndefined();
    expect(game.state.players.p2.trash).not.toContain(first);
    expect(game.state.players.p2.trash).toHaveLength(1);
    expect(game.state.players.p2.trash[0]).not.toBe(first);
    expect(game.state.cards[game.state.players.p2.trash[0]!]!.defId).toBe(firstDefId);
    expect(game.state.cards[second]!.defId).toBe(researchers.id);
  });

  it("Sabotage: offers only non-unit cards and recycles the chosen one", () => {
    const game = makeGame(
      {
        p1: { hand: [sabotage.id], mainDeck: Array<string>(4).fill(filler.id) },
        p2: {
          hand: [sergeant.id, mindSpell.id, filler.id],
          mainDeck: Array<string>(4).fill(filler.id),
        },
      },
      defs,
    );
    const [unitId, spellId, otherSpellId] = game.state.players.p2.hand as [
      CardInstanceId,
      CardInstanceId,
      CardInstanceId,
    ];
    game.play(sabotage.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([spellId, otherSpellId].sort());
    expect(optionsOf(game)).not.toContain(unitId);
    const applied = game.decide([spellId]);
    resolveAll(game);
    expect(applied.events).toContainEqual({ kind: "recycled", seat: "p2", count: 1 });
    expect(namedIn(game, "p2", "hand", mindSpell.id)).toHaveLength(0);
    expect(namedIn(game, "p2", "hand", sergeant.id)).toHaveLength(1);
    const deck = game.state.players.p2.mainDeck;
    expect(deck[deck.length - 1]).not.toBe(spellId);
    expect(game.state.cards[deck[deck.length - 1]!]!.defId).toBe(mindSpell.id);
  });

  it("Insightful Investigator: pays 2 XP, discards the chosen card and draws 1 for them", () => {
    const game = makeGame(
      {
        p1: {
          hand: [investigator.id],
          mainDeck: Array<string>(4).fill(filler.id),
        },
        p2: {
          hand: [sergeant.id, researchers.id],
          mainDeck: [filler.id, filler.id],
        },
      },
      defs,
    );
    game.edit((draft) => {
      draft.players.p1.xp = 2;
    });
    const [sergeantId] = game.state.players.p2.hand as [CardInstanceId, CardInstanceId];
    game.play(investigator.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(game, true);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([...game.state.players.p2.hand].sort());
    game.decide([sergeantId]);
    resolveAll(game);
    expect(game.state.players.p1.xp).toBe(0);
    expect(namedIn(game, "p2", "hand", sergeant.id)).toHaveLength(0);
    expect(namedIn(game, "p2", "trash", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "hand", filler.id)).toHaveLength(1);
  });

  it("Insightful Investigator: without 2 XP the payment is not offered", () => {
    const game = makeGame(
      {
        p1: { hand: [investigator.id], mainDeck: Array<string>(4).fill(filler.id) },
        p2: { hand: [sergeant.id], mainDeck: [filler.id] },
      },
      defs,
    );
    game.edit((draft) => {
      draft.players.p1.xp = 1;
    });
    game.play(investigator.id);
    resolveAll(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.players.p1.xp).toBe(1);
    expect(namedIn(game, "p2", "hand", sergeant.id)).toHaveLength(1);
  });

  it("Scuttle Crab: Deathknell reveals the hand, exposes facedown cards to its controller this turn, and gains 1 XP", () => {
    const game = makeGame(
      {
        p1: {
          base: [sergeant.id, mindsplitter.id],
          hand: [scuttle.id, vengeance.id],
          mainDeck: Array<string>(4).fill(filler.id),
        },
        p2: {
          base: [sergeant.id],
          hand: [researchers.id, filler.id],
          mainDeck: Array<string>(4).fill(filler.id),
        },
      },
      defs,
    );
    const p1Unit = namedIn(game, "p1", "base", sergeant.id)[0]!;
    const p1Guard = namedIn(game, "p1", "base", mindsplitter.id)[0]!;
    const p2Guard = namedIn(game, "p2", "base", sergeant.id)[0]!;
    const p2Card = namedIn(game, "p2", "hand", researchers.id)[0]!;
    game.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
      draft.cards[draft.battlefields[0]!.card]!.controller = "p1";
      draft.battlefields[0]!.facedown = moveCard(
        draft,
        p1Unit,
        { zone: "facedown", battlefield: 0 },
        { controller: "p1" },
      );
      moveCard(
        draft,
        p1Guard,
        { zone: "battlefield", battlefield: 0, slot: "units" },
        { controller: "p1" },
      );
      draft.battlefields[1]!.controller = "p2";
      draft.cards[draft.battlefields[1]!.card]!.controller = "p2";
      draft.battlefields[1]!.facedown = moveCard(
        draft,
        p2Card,
        { zone: "facedown", battlefield: 1 },
        { controller: "p2" },
      );
      moveCard(
        draft,
        p2Guard,
        { zone: "battlefield", battlefield: 1, slot: "units" },
        { controller: "p2" },
      );
    });
    const p1Facedown = game.state.battlefields[0]!.facedown!;
    const p2Facedown = game.state.battlefields[1]!.facedown!;
    const beforeP1 = projectState(game.state, "p1");
    expect(beforeP1.battlefields[1]!.facedown).not.toBe(p2Facedown);
    expect(beforeP1.cards[beforeP1.battlefields[1]!.facedown!]!.defId).toBe(HIDDEN_DEF_ID);
    expect(beforeP1.cards[p1Facedown]!.defId).not.toBe(HIDDEN_DEF_ID);

    game.play(scuttle.id);
    resolveAll(game);
    game.play(vengeance.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const crabId = namedIn(game, "p1", "base", scuttle.id)[0]!;
    game.decide([crabId]);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", scuttle.id)).toHaveLength(0);

    expect(game.state.players.p1.xp).toBe(1);
    const p1View = projectState(game.state, "p1");
    expect(p1View.cards[p1Facedown]!.defId).not.toBe(HIDDEN_DEF_ID);
    expect(p1View.battlefields[1]!.facedown).toBe(p2Facedown);
    expect(p1View.cards[p2Facedown]!.defId).toBe(researchers.id);
    const p2View = projectState(game.state, "p2");
    expect(p2View.battlefields[0]!.facedown).not.toBe(p1Facedown);
    expect(p2View.cards[p2View.battlefields[0]!.facedown!]!.defId).toBe(HIDDEN_DEF_ID);
    expect(p2View.battlefields[1]!.facedown).toBe(p2Facedown);
    expect(p2View.cards[p2Facedown]!.defId).toBe(researchers.id);

    // The effect lasts only this turn.
    game.apply({ type: "endTurn", seat: "p1" });
    resolveAll(game);
    const afterP1 = projectState(game.state, "p1");
    expect(afterP1.battlefields[1]!.facedown).not.toBe(p2Facedown);
    expect(afterP1.cards[afterP1.battlefields[1]!.facedown!]!.defId).toBe(HIDDEN_DEF_ID);
  });

  it("Bone Skewer: they play the chosen unit to the chosen battlefield ignoring costs, then it is stunned", () => {
    const game = makeGame(
      {
        p1: { hand: [boneSkewer.id], mainDeck: Array<string>(4).fill(filler.id) },
        p2: {
          hand: [sergeant.id, researchers.id],
          mainDeck: Array<string>(4).fill(filler.id),
        },
      },
      defs,
    );
    const [unitId] = game.state.players.p2.hand as [CardInstanceId, CardInstanceId];
    const play = game.apply({
      type: "playCard",
      seat: "p1",
      cardId: game.state.players.p1.hand[0]!,
    });
    void play;
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const battlefield = game.state.battlefields[1]!.card;
    game.decide([battlefield]);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([...game.state.players.p2.hand].sort());
    game.decide([unitId]);
    resolveAll(game);
    const bf = game.state.battlefields[1]!;
    expect(bf.units).toHaveLength(1);
    const played = bf.units[0]!;
    expect(played).not.toBe(unitId);
    expect(game.state.cards[played]!.defId).toBe(sergeant.id);
    expect(game.state.cards[played]!.controller).toBe("p2");
    expect(game.state.cards[played]!.stunned).toBe(true);
    expect(game.state.runePools.p2.energy).toBe(0);
    expect(game.state.cards[unitId]).toBeUndefined();
  });
});
