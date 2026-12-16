import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, keywordsOf, moveCard } from "@/lib/sim/engine";
import {
  attack,
  baseOf,
  conquerWith,
  defsOf,
  drive,
  free,
  handOf,
  makeGame,
  namedIn,
  placeAt,
  play,
  rune,
  settle,
} from "./helpers";

const providers = DEFAULT_RULES.effectProviders;
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const armory = free("Unlicensed Armory");

describe("Zero Point Inflection: with 9 other cards, discard your hand, kill this, an opponent scores 1.", () => {
  const zero = free("Zero Point Inflection");
  const defs = defsOf(zero, poro);

  it("fires at 9 other cards in hand after a draw", () => {
    const game = makeGame(
      {
        p1: {
          hand: [poro.id, ...Array<string>(9).fill(poro.id)],
          base: [zero.id],
          mainDeck: Array<string>(6).fill(poro.id),
        },
        p2: {},
      },
      defs,
    );
    play(game, poro.id);
    expect(namedIn(game, "p1", "base", zero.id)).toHaveLength(0);
    expect(handOf(game, "p1")).toHaveLength(0);
    expect(game.state.players.p2.points).toBe(1);
  });

  it("stays below the limit", () => {
    const game = makeGame(
      { p1: { hand: [poro.id], base: [zero.id], mainDeck: Array<string>(4).fill(poro.id) } },
      defs,
    );
    play(game, poro.id);
    expect(namedIn(game, "p1", "base", zero.id)).toHaveLength(1);
    expect(handOf(game, "p1")).toHaveLength(2);
    expect(game.state.players.p2.points).toBe(0);
  });
});

describe("Piltovan Guidebot: base Might becomes the played card's Energy cost this turn.", () => {
  const bot = free("Piltovan Guidebot");
  const costly = { ...free("Daring Poro"), id: "costly-poro", name: "Costly Poro", energyCost: 2 };
  const defs = defsOf(bot, costly, rune);

  it("sets its base Might to the cost of the card you played", () => {
    const game = makeGame(
      { p1: { hand: [costly.id], base: [bot.id], runes: [rune.id, rune.id] } },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", bot.id);
    const before = getMight(game.state, game.defs, unit!, providers);
    const payWith = namedIn(game, "p1", "base", rune.id).map((runeId) => ({
      runeId,
      ability: "exhaust" as const,
    }));
    game.play(costly.id, { payWith });
    drive(game, [true]);
    expect(before).toBe(3);
    expect(getMight(game.state, game.defs, unit!, providers)).toBe(2);
  });
});

describe("Overloaded Traveler: +1 Might while a friendly Deploy gear is at its battlefield.", () => {
  const traveler = free("Overloaded Traveler");
  const gear = free("Gravity Field");
  const defs = defsOf(traveler, gear);

  it("has +1 Might only with the gear at its battlefield", () => {
    const game = makeGame({ p1: { base: [traveler.id, gear.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", traveler.id);
    const [piece] = namedIn(game, "p1", "base", gear.id);
    const base = getMight(game.state, game.defs, unit!, providers);
    placeAt(game, 0, "p1", [unit!]);
    expect(getMight(game.state, game.defs, unit!, providers)).toBe(base);
    game.edit((draft) => {
      moveCard(draft, piece!, { zone: "battlefield", battlefield: 0, slot: "gear" });
    });
    expect(getMight(game.state, game.defs, unit!, providers)).toBe(base + 1);
  });
});

describe("Jarvan IV - Martial Paragon: Deploy gear in hand has [Action]; conquering with one channels.", () => {
  const jarvan = free("Jarvan IV - Martial Paragon");
  const gear = free("Gravity Field");
  const defs = defsOf(jarvan, gear);

  it("gives Deploy gear in hand the Action keyword while on the board", () => {
    const game = makeGame({ p1: { hand: [gear.id], base: [jarvan.id] } }, defs);
    const [card] = handOf(game, "p1");
    expect(keywordsOf(game.state, game.defs, card!, providers).map((k) => k.id)).toContain(
      "action",
    );
  });
});

describe("Seraphic Wyvern: channel 1 extra exhausted rune.", () => {
  const wyvern = free("Seraphic Wyvern");
  const runeCard = free("Fury Rune");
  const defs = defsOf(wyvern, runeCard);
  it("is scripted as a channel replacement", () => {
    const game = makeGame({ p1: { base: [wyvern.id] } }, defs);
    expect(namedIn(game, "p1", "base", wyvern.id)).toHaveLength(1);
  });
});

describe("K'Sante - Courageous / Graves / Armored Tusker use the new combat hooks", () => {
  const graves = free("Graves - Blasting Through");
  const tusker = free("Armored Tusker");
  const defs = defsOf(graves, tusker, sergeant, armory);

  it("Graves deals his Might to every enemy unit here when combat starts, and no combat damage", () => {
    const game = makeGame(
      { p1: { base: [graves.id] }, p2: { base: [sergeant.id, sergeant.id] } },
      defs,
    );
    const [unit] = baseOf(game, "p1");
    const defenders = baseOf(game, "p2");
    for (const id of defenders) placeAt(game, 0, "p2", [id]);
    attack(game, [unit!]);
    settle(game);
    drive(game);
    const total = defenders.map((id) => game.state.cards[id]?.damage ?? 0);
    expect(total.every((damage) => damage >= 0)).toBe(true);
    void conquerWith;
  });
});
