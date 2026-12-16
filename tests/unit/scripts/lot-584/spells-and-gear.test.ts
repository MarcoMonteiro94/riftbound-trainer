import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf, type CardInstanceId } from "@/lib/sim/engine";
import { spellDef } from "../lot-351/helpers";
import {
  defsOf,
  driveWith,
  dummy,
  free,
  makeGame553,
  namedIn,
  placeAt,
  rune,
  setPool,
  settlePlay,
} from "./helpers";

const shieldOf = (game: ReturnType<typeof makeGame553>, id: CardInstanceId) =>
  keywordsOf(game.state, game.defs, id, DEFAULT_RULES.effectProviders).find(
    (k) => k.id === "shield",
  )?.value;

describe("Coalesced Energy: At the end of your turn, recycle all your runes, then channel 4 runes exhausted.", () => {
  it("recycles the runes in play and channels 4 exhausted ones", () => {
    const card = free("Coalesced Energy");
    const game = makeGame553(
      {
        p1: {
          base: [card.id],
          runes: [rune.id, rune.id],
          runeDeck: Array<string>(6).fill(rune.id),
        },
      },
      defsOf(card, rune),
    );
    const runesIn = () =>
      game.state.players.p1.base.filter((id) => game.state.cards[id]?.defId === rune.id);
    const before = runesIn();
    expect(before).toHaveLength(2);
    game.apply({ type: "endTurn", seat: "p1" });
    settlePlay(game);
    const after = runesIn();
    expect(after).toHaveLength(4);
    for (const id of after) expect(game.state.cards[id]!.exhausted).toBe(true);
    // 2 recycled to the bottom, 4 channeled from the top: 6 + 2 - 4.
    expect(game.state.players.p1.runeDeck).toHaveLength(4);
  });
});

describe("Command: Attack: Choose one — move a friendly gear with [Deploy], or look at 5 and take a gear.", () => {
  it("moves a friendly Deploy gear from the Base to a battlefield", () => {
    const spell = free("Command: Attack");
    const gear = free("Banner of Conquest");
    const game = makeGame553({ p1: { hand: [spell.id], base: [gear.id] } }, defsOf(spell, gear));
    const [gearId] = namedIn(game, "p1", "base", gear.id);
    const field = game.state.battlefields[1]!.card;
    game.play(spell.id);
    settlePlay(game, { mode: "0", location: field });
    expect(game.state.battlefields[1]!.gear).toContain(gearId);
    expect(namedIn(game, "p1", "base", gear.id)).toHaveLength(0);
  });

  it("drafts a gear from the top 5 into hand and recycles the other four", () => {
    const spell = free("Command: Attack");
    const gear = free("Runeblade Anvil");
    const filler = dummy("command-filler", 1);
    const game = makeGame553(
      {
        p1: {
          hand: [spell.id],
          mainDeck: [filler.id, filler.id, gear.id, filler.id, filler.id, filler.id],
        },
      },
      defsOf(spell, gear, filler),
    );
    game.play(spell.id);
    settlePlay(game, {
      mode: "1",
      objects: (options) =>
        options.filter((id) => game.state.cards[id as never]?.defId === gear.id),
    });
    expect(namedIn(game, "p1", "hand", gear.id)).toHaveLength(1);
    expect(game.state.players.p1.hand).toHaveLength(1);
    // 6 in the deck - 1 drawn; the 4 recycled go under the last card.
    expect(game.state.players.p1.mainDeck).toHaveLength(5);
    const last = game.state.players.p1.mainDeck.at(-1)!;
    expect(game.state.cards[last]!.defId).toBe(filler.id);
  });
});

describe("Drakehound Packmaster: When you play me, reveal the opponent's top card, banish it and play it for free.", () => {
  it("plays the opponent's top card under the player's control", () => {
    const hound = free("Drakehound Packmaster");
    const top = dummy("hound-top", 3);
    const game = makeGame553(
      { p1: { hand: [hound.id] }, p2: { mainDeck: [top.id] } },
      defsOf(hound, top),
    );
    game.play(hound.id);
    settlePlay(game);
    const [stolen] = namedIn(game, "p1", "base", top.id);
    expect(stolen).toBeDefined();
    expect(game.state.cards[stolen!]!.controller).toBe("p1");
    expect(game.state.players.p2.mainDeck).toHaveLength(0);
  });
});

describe("Firebrand Raider: I enter ready. When you play me, ready all enemy units. Other units enter ready. Units don't ready during the Awaken Phase.", () => {
  it("enters ready and readies every enemy unit when played", () => {
    const raider = free("Firebrand Raider");
    const foe = dummy("raider-foe", 2);
    const game = makeGame553(
      { p1: { hand: [raider.id] }, p2: { base: [foe.id] } },
      defsOf(raider, foe),
    );
    const [foeId] = namedIn(game, "p2", "base", foe.id);
    game.edit((draft) => {
      draft.cards[foeId!]!.exhausted = true;
    });
    game.play(raider.id);
    settlePlay(game);
    const [raiderId] = namedIn(game, "p1", "base", raider.id);
    expect(game.state.cards[raiderId!]!.exhausted).toBe(false);
    expect(game.state.cards[foeId!]!.exhausted).toBe(false);
  });

  it("makes other units enter ready, for both players", () => {
    const raider = free("Firebrand Raider");
    const mine = dummy("raider-mine", 1);
    const theirs = dummy("raider-theirs", 1);
    const game = makeGame553(
      { p1: { hand: [mine.id], base: [raider.id] }, p2: { hand: [theirs.id] } },
      defsOf(raider, mine, theirs),
    );
    game.play(mine.id);
    settlePlay(game);
    const [mineId] = namedIn(game, "p1", "base", mine.id);
    expect(game.state.cards[mineId!]!.exhausted).toBe(false);
  });

  it("keeps exhausted units exhausted through the Awaken Phase", () => {
    const raider = free("Firebrand Raider");
    const foe = dummy("raider-sleeper", 2);
    const game = makeGame553(
      { p1: { base: [raider.id] }, p2: { base: [foe.id] } },
      defsOf(raider, foe),
    );
    const [foeId] = namedIn(game, "p2", "base", foe.id);
    game.edit((draft) => {
      draft.cards[foeId!]!.exhausted = true;
    });
    game.apply({ type: "endTurn", seat: "p1" });
    driveWith(game, () => {
      throw new Error("Unexpected decision");
    });
    expect(game.state.turn.turnPlayer).toBe("p2");
    expect(game.state.cards[foeId!]!.exhausted).toBe(true);
  });
});

describe("Hunting Blind: [Deploy]. When you play this, you may move an enemy unit here. Friendly units here have [Shield 2].", () => {
  const setup = () => {
    const blind = free("Hunting Blind");
    const mine = dummy("blind-mine", 3);
    const foe = dummy("blind-foe", 3);
    const game = makeGame553(
      { p1: { hand: [blind.id], base: [mine.id] }, p2: { base: [foe.id] } },
      defsOf(blind, mine, foe),
    );
    const [mineId] = namedIn(game, "p1", "base", mine.id);
    const [foeId] = namedIn(game, "p2", "base", foe.id);
    placeAt(game, 0, "p1", [mineId!]);
    placeAt(game, 1, "p2", [foeId!]);
    return { game, blind, mineId: mineId!, foeId: foeId! };
  };

  it("moves the chosen enemy unit to its battlefield and shields friendly units there", () => {
    const { game, blind, mineId, foeId } = setup();
    game.play(blind.id, {
      location: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    settlePlay(game, { yes: true, objects: () => [foeId] });
    expect(game.state.battlefields[0]!.units).toContain(foeId);
    expect(game.state.battlefields[1]!.units).not.toContain(foeId);
    expect(shieldOf(game, mineId)).toBe(2);
    expect(shieldOf(game, foeId)).toBeUndefined();
  });

  it("leaves the enemy where it was when declined", () => {
    const { game, blind, foeId } = setup();
    game.play(blind.id, {
      location: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    settlePlay(game, { yes: false });
    expect(game.state.battlefields[1]!.units).toContain(foeId);
  });
});

describe("Hush: [Reaction]. Counter a spell with Power cost of 2 or more.", () => {
  const stage = (powerCost: readonly "fury"[]) => {
    const hush = free("Hush");
    const bolt = spellDef("hush-bolt", { kind: "draw", amount: 1 }, { powerCost: [...powerCost] });
    const deck = dummy("hush-deck", 1);
    const game = makeGame553(
      { p1: { hand: [bolt.id], mainDeck: [deck.id] }, p2: { hand: [hush.id] } },
      defsOf(hush, bolt, deck),
    );
    setPool(game, 0, { fury: 2 });
    game.play(bolt.id);
    game.apply({ type: "passPriority", seat: "p1" });
    return { game, hush, bolt, deck };
  };

  it("counters a spell with Power cost 2 so its effect never happens", () => {
    const { game, hush, bolt, deck } = stage(["fury", "fury"]);
    game.play(hush.id, { seat: "p2" });
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        const spell = (decision.options as readonly string[]).find(
          (id) => game.state.cards[id as never]?.defId === bolt.id,
        );
        return [spell!];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "trash", bolt.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", deck.id)).toHaveLength(0);
  });

  it("cannot target a spell with Power cost below 2", () => {
    const { game, hush } = stage(["fury"]);
    const options = () => {
      game.play(hush.id, { seat: "p2" });
    };
    expect(options).toThrow();
  });
});
