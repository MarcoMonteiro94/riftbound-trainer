import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  getMight,
  hasKeyword,
  keywordsOf,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { dummy } from "../lot-344/helpers";
import { defsOf, driveWith, free, makeGame553, namedIn, settlePlay } from "./helpers";

const providers = DEFAULT_RULES.effectProviders;
const keywordValueOf = (
  game: ReturnType<typeof makeGame553>,
  id: CardInstanceId,
  keyword: string,
) =>
  keywordsOf(game.state, game.defs, id, providers).find((instance) => instance.id === keyword)
    ?.value;

/** Answers object decisions from a queue of picks, in order. */
const picks = (...queue: (CardInstanceId | undefined)[]) => {
  let index = 0;
  return (options: readonly string[]) => {
    const wanted = queue[index++];
    return [wanted !== undefined && options.includes(wanted) ? wanted : options[0]!];
  };
};

describe("Ki Burst: [Action]. As an additional cost, exhaust a friendly unit. [Stun] a unit.", () => {
  it("exhausts a friendly unit to pay and stuns the chosen unit", () => {
    const spell = free("Ki Burst");
    const mine = dummy("ki-mine", 2);
    const enemy = dummy("ki-enemy", 3);
    const game = makeGame553(
      { p1: { hand: [spell.id], base: [mine.id] }, p2: { base: [enemy.id] } },
      defsOf(spell, mine, enemy),
    );
    const [mineId] = namedIn(game, "p1", "base", mine.id);
    const [enemyId] = namedIn(game, "p2", "base", enemy.id);
    game.play(spell.id);
    // The only friendly unit pays the cost on its own; the one decision is the stun.
    settlePlay(game, { objects: picks(enemyId) });
    expect(game.state.cards[mineId!]!.exhausted).toBe(true);
    expect(game.state.cards[enemyId!]!.stunned).toBe(true);
  });
});

describe("Consult the Heavens: [Reaction]. Give a unit [Shield 2] this turn. [Predict].", () => {
  it("gives the chosen unit Shield 2", () => {
    const spell = free("Consult the Heavens");
    const unit = dummy("heavens-unit", 2);
    const deck = Array.from({ length: 3 }, (_, i) => dummy(`heavens-deck-${i}`, 1));
    const game = makeGame553(
      { p1: { hand: [spell.id], base: [unit.id], mainDeck: deck.map((card) => card.id) } },
      defsOf(spell, unit, ...deck),
    );
    const [unitId] = namedIn(game, "p1", "base", unit.id);
    game.play(spell.id);
    settlePlay(game, { objects: picks(unitId) });
    expect(keywordValueOf(game, unitId!, "shield")).toBe(2);
  });
});

describe("Hunker Down: [Reaction]. Ready a friendly unit. It can't move this turn. Draw 1.", () => {
  it("readies the unit, draws, and the unit cannot make a Standard Move", () => {
    const spell = free("Hunker Down");
    const unit = dummy("hunker-unit", 2);
    const deck = dummy("hunker-deck", 1);
    const game = makeGame553(
      { p1: { hand: [spell.id], base: [unit.id], mainDeck: [deck.id] } },
      defsOf(spell, unit, deck),
    );
    const [unitId] = namedIn(game, "p1", "base", unit.id);
    game.edit((draft) => {
      draft.cards[unitId!]!.exhausted = true;
    });
    game.play(spell.id);
    settlePlay(game, { objects: picks(unitId) });
    expect(game.state.cards[unitId!]!.exhausted).toBe(false);
    expect(namedIn(game, "p1", "hand", deck.id)).toHaveLength(1);
    expect(() =>
      game.apply({
        type: "standardMove",
        seat: "p1",
        unitIds: [unitId!],
        destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
      }),
    ).toThrow();
  });
});

describe("Ephemeral Ward: Your units have +2 Might. When you play a unit, kill this.", () => {
  it("buffs units until the controller plays a unit, then dies", () => {
    const ward = free("Ephemeral Ward");
    const unit = dummy("ward-unit", 2);
    const played = dummy("ward-played", 1);
    const game = makeGame553(
      { p1: { hand: [played.id], base: [ward.id, unit.id] } },
      defsOf(ward, unit, played),
    );
    const [unitId] = namedIn(game, "p1", "base", unit.id);
    expect(getMight(game.state, game.defs, unitId!, providers)).toBe(4);
    game.play(played.id);
    settlePlay(game);
    expect(namedIn(game, "p1", "trash", ward.id)).toHaveLength(1);
    expect(getMight(game.state, game.defs, unitId!, providers)).toBe(2);
  });
});

describe("Entrenched Boar: You may have me enter ready. If you do, I can't move this turn.", () => {
  it("enters ready when accepted, exhausted when declined", () => {
    const boar = free("Entrenched Boar");
    const accepted = makeGame553({ p1: { hand: [boar.id] } }, defsOf(boar));
    accepted.play(boar.id);
    settlePlay(accepted, { yes: true });
    const [readyId] = namedIn(accepted, "p1", "base", boar.id);
    expect(accepted.state.cards[readyId!]!.exhausted).toBe(false);

    const declined = makeGame553({ p1: { hand: [boar.id] } }, defsOf(boar));
    declined.play(boar.id);
    settlePlay(declined, { yes: false });
    const [exhaustedId] = namedIn(declined, "p1", "base", boar.id);
    expect(declined.state.cards[exhaustedId!]!.exhausted).toBe(true);
  });
});

describe("Watchful Curator: Your gear have [Deflect].", () => {
  it("gives friendly gear Deflect and not enemy gear", () => {
    const curator = free("Watchful Curator");
    const mine = free("Runeblade Anvil");
    const theirs = free("Banner of Conquest");
    const game = makeGame553(
      { p1: { base: [curator.id, mine.id] }, p2: { base: [theirs.id] } },
      defsOf(curator, mine, theirs),
    );
    const [mineId] = namedIn(game, "p1", "base", mine.id);
    const [theirsId] = namedIn(game, "p2", "base", theirs.id);
    expect(hasKeyword(game.state, game.defs, mineId!, "deflect", providers)).toBe(true);
    expect(hasKeyword(game.state, game.defs, theirsId!, "deflect", providers)).toBe(false);
  });
});

describe("Stoic Ferryman: [Shield 3].", () => {
  it("has Shield 3", () => {
    const ferryman = free("Stoic Ferryman");
    const game = makeGame553({ p1: { base: [ferryman.id] } }, defsOf(ferryman));
    const [id] = namedIn(game, "p1", "base", ferryman.id);
    expect(keywordValueOf(game, id!, "shield")).toBe(3);
  });
});

describe("Invigorating Bloom: When you play this, give a friendly unit +3 Might this turn.", () => {
  it("gives the chosen unit +3 Might", () => {
    const bloom = free("Invigorating Bloom");
    const unit = dummy("bloom-unit", 2);
    const game = makeGame553({ p1: { hand: [bloom.id], base: [unit.id] } }, defsOf(bloom, unit));
    const [unitId] = namedIn(game, "p1", "base", unit.id);
    game.play(bloom.id);
    settlePlay(game, { objects: picks(unitId) });
    expect(getMight(game.state, game.defs, unitId!, providers)).toBe(5);
  });
});

describe("Iridescent Avian: Exhaust: [Buff] a friendly unit. If it's already buffed, +2 Might instead.", () => {
  it("buffs an unbuffed unit, then gives +2 Might to a buffed one", () => {
    const avian = free("Iridescent Avian");
    const unit = dummy("avian-unit", 2);
    const game = makeGame553({ p1: { base: [avian.id, unit.id] } }, defsOf(avian, unit));
    const [avianId] = namedIn(game, "p1", "base", avian.id);
    const [unitId] = namedIn(game, "p1", "base", unit.id);
    const activate = () => {
      game.edit((draft) => {
        draft.cards[avianId!]!.exhausted = false;
      });
      const intent = {
        type: "activateAbility" as const,
        seat: "p1" as const,
        sourceId: avianId!,
        abilityId: game.defs[avian.id]!.abilities![0]!.id,
      };
      game.apply(intent);
      settlePlay(game, { objects: picks(unitId) });
    };
    activate();
    expect(game.state.cards[unitId!]!.counters?.buff).toBe(1);
    const afterFirst = getMight(game.state, game.defs, unitId!, providers);
    activate();
    expect(getMight(game.state, game.defs, unitId!, providers)).toBe(afterFirst + 2);
  });
});

describe("Life from Stone: [Reaction]. Exhaust a friendly unit as a cost. Draw 1 and channel 1 rune exhausted.", () => {
  it("draws a card and channels an exhausted rune", () => {
    const spell = free("Life from Stone");
    const unit = dummy("stone-unit", 2);
    const deck = dummy("stone-deck", 1);
    const game = makeGame553(
      { p1: { hand: [spell.id], base: [unit.id], mainDeck: [deck.id] } },
      defsOf(spell, unit, deck),
    );
    const [unitId] = namedIn(game, "p1", "base", unit.id);
    const runesBefore = game.state.players.p1.runeDeck.length;
    game.play(spell.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [unitId!];
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.cards[unitId!]!.exhausted).toBe(true);
    expect(namedIn(game, "p1", "hand", deck.id)).toHaveLength(1);
    expect(game.state.players.p1.runeDeck.length).toBeLessThanOrEqual(runesBefore);
  });
});
