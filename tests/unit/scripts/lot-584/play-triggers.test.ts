import { describe, expect, it } from "vitest";
import {
  defsOf,
  dummy,
  free,
  makeGame553,
  namedIn,
  placeAt,
  runCombat,
  settlePlay,
} from "./helpers";

const tokensAt = (game: ReturnType<typeof makeGame553>, index: 0 | 1, defId: string) =>
  [...game.state.battlefields[index]!.units, ...game.state.battlefields[index]!.gear].filter(
    (id) => game.state.cards[id]?.defId === defId,
  );

describe("Amateur Demolitionist: When you play me, play a Bomb gear token to a battlefield.", () => {
  it("puts a Bomb at a battlefield the player controls when they choose it", () => {
    const card = free("Amateur Demolitionist");
    const holder = dummy("demolitionist-holder", 1);
    const game = makeGame553({ p1: { hand: [card.id], base: [holder.id] } }, defsOf(card, holder));
    placeAt(game, 1, "p1", namedIn(game, "p1", "base", holder.id));
    const field = game.state.battlefields[1]!.card;
    game.play(card.id);
    settlePlay(game, { objects: () => [field] });
    expect(tokensAt(game, 1, "token:Bomb")).toHaveLength(1);
    expect(tokensAt(game, 0, "token:Bomb")).toHaveLength(0);
  });

  it.each(["Amateur Demolitionist", "Ziggs - Short-Fused"])(
    "%s offers both battlefields, not the Base, when neither is controlled",
    (name) => {
      const card = free(name);
      const game = makeGame553({ p1: { hand: [card.id] } }, defsOf(card));
      const fields = game.state.battlefields.map((battlefield) => battlefield.card);
      const offered: (readonly string[])[] = [];
      game.play(card.id);
      settlePlay(game, {
        objects: (options) => {
          offered.push(options);
          return [fields[1]!];
        },
      });
      expect(offered).toEqual([fields]);
      expect(tokensAt(game, 1, "token:Bomb")).toHaveLength(1);
      expect(namedIn(game, "p1", "base", "token:Bomb")).toHaveLength(0);
    },
  );
});

describe("Antagonistic Apparatus: I enter ready. When you play me, play a ready 3 Might Mech here.", () => {
  it("enters ready and brings a ready Mech to the same location", () => {
    const card = free("Antagonistic Apparatus");
    const game = makeGame553({ p1: { hand: [card.id] } }, defsOf(card));
    game.play(card.id);
    settlePlay(game);
    const [self] = namedIn(game, "p1", "base", card.id);
    const [mech] = namedIn(game, "p1", "base", "token:Mech");
    expect(game.state.cards[self!]!.exhausted).toBe(false);
    expect(mech).toBeDefined();
    expect(game.state.cards[mech!]!.exhausted).toBe(false);
  });
});

describe("Bilgewater Tracker: When you play me, deal 1 to each of up to 2 units.", () => {
  it("deals 1 to each chosen unit and spares the rest", () => {
    const card = free("Bilgewater Tracker");
    const a = dummy("tracker-a", 5);
    const b = dummy("tracker-b", 5);
    const c = dummy("tracker-c", 5);
    const game = makeGame553(
      { p1: { hand: [card.id] }, p2: { base: [a.id, b.id, c.id] } },
      defsOf(card, a, b, c),
    );
    const [aId] = namedIn(game, "p2", "base", a.id);
    const [bId] = namedIn(game, "p2", "base", b.id);
    const [cId] = namedIn(game, "p2", "base", c.id);
    game.play(card.id);
    settlePlay(game, { objects: () => [aId!, bId!] });
    const dmg = (id: string) => game.state.cards[id as never]!.damage;
    expect(dmg(aId!)).toBe(1);
    expect(dmg(bId!)).toBe(1);
    expect(dmg(cId!)).toBe(0);
  });

  it("deals nothing when no unit is chosen", () => {
    const card = free("Bilgewater Tracker");
    const a = dummy("tracker-d", 5);
    const game = makeGame553({ p1: { hand: [card.id] }, p2: { base: [a.id] } }, defsOf(card, a));
    const [aId] = namedIn(game, "p2", "base", a.id);
    game.play(card.id);
    settlePlay(game, { objects: () => [] });
    expect(game.state.cards[aId!]!.damage).toBe(0);
  });
});

describe("Blossoming Dreamroot: [Deploy]. When you win a combat here, draw 1.", () => {
  it("draws 1 when its controller wins a combat at its battlefield", () => {
    const root = free("Blossoming Dreamroot");
    const attacker = dummy("root-attacker", 5);
    const defender = dummy("root-defender", 1);
    const deck = dummy("root-deck", 1);
    const game = makeGame553(
      {
        p1: { base: [root.id, attacker.id], mainDeck: [deck.id, deck.id] },
        p2: { base: [defender.id] },
      },
      defsOf(root, attacker, defender, deck),
    );
    const [rootId] = namedIn(game, "p1", "base", root.id);
    const [attackerId] = namedIn(game, "p1", "base", attacker.id);
    const [defenderId] = namedIn(game, "p2", "base", defender.id);
    placeAt(game, 0, "p2", [defenderId!]);
    game.edit((draft) => {
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== rootId);
      draft.battlefields[0]!.gear.push(rootId!);
    });
    const before = game.state.players.p1.hand.length;
    runCombat(game, [attackerId!], 0);
    expect(namedIn(game, "p2", "trash", defender.id)).toHaveLength(1);
    expect(game.state.players.p1.hand).toHaveLength(before + 1);
  });

  it("draws nothing when the combat is at another battlefield", () => {
    const root = free("Blossoming Dreamroot");
    const attacker = dummy("root-attacker2", 5);
    const defender = dummy("root-defender2", 1);
    const deck = dummy("root-deck2", 1);
    const game = makeGame553(
      {
        p1: { base: [root.id, attacker.id], mainDeck: [deck.id, deck.id] },
        p2: { base: [defender.id] },
      },
      defsOf(root, attacker, defender, deck),
    );
    const [rootId] = namedIn(game, "p1", "base", root.id);
    const [attackerId] = namedIn(game, "p1", "base", attacker.id);
    const [defenderId] = namedIn(game, "p2", "base", defender.id);
    placeAt(game, 1, "p2", [defenderId!]);
    game.edit((draft) => {
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== rootId);
      draft.battlefields[0]!.gear.push(rootId!);
    });
    const before = game.state.players.p1.hand.length;
    runCombat(game, [attackerId!], 1);
    expect(game.state.players.p1.hand).toHaveLength(before);
  });
});
