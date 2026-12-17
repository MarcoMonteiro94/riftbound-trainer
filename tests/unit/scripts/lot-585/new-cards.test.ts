import { describe, expect, it } from "vitest";
import { findCatalogCard } from "@/lib/sim/cards/catalog";
import {
  DEFAULT_RULES,
  getMight,
  hasKeyword,
  legalIntents,
  turnCounterValue,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { dummy } from "../lot-344/helpers";
import { defsOf, free, makeGame585, namedIn, placeAt, settlePlay, toTrash } from "./helpers";

const providers = DEFAULT_RULES.effectProviders;
type Game = ReturnType<typeof makeGame585>;
const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);
const activate = (game: Game, sourceId: CardInstanceId) =>
  game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId,
    abilityId: game.defs[game.state.cards[sourceId]!.defId]!.abilities![0]!.id,
  });

describe("Ekko - Revolutionary: the printed [Action] is a keyword again", () => {
  it("keeps Assault and Action in the catalog", () => {
    const keywords = findCatalogCard("Ekko - Revolutionary")!.printedKeywords.map((k) => k.name);
    expect(keywords).toEqual(["Assault", "Action"]);
  });
});

describe("Wanderer's Seal: [Reaction], exhaust: add one power of any domain", () => {
  it("exhausts and adds a power", () => {
    const seal = free("Wanderer's Seal");
    const game = makeGame585({ p1: { base: [seal.id] } }, defsOf(seal));
    const [id] = namedIn(game, "p1", "base", seal.id);
    const before = game.state.runePools.p1.universal;
    activate(game, id!);
    expect(game.state.cards[id!]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.universal).toBe(before + 1);
  });
});

describe("Scrap: [Reaction], exhaust, kill this: add 1 energy", () => {
  it("is killed and adds energy", () => {
    const spell = free("Upgrade!!!");
    const game = makeGame585({ p1: { hand: [spell.id] } }, defsOf(spell));
    game.play(spell.id);
    settlePlay(game, { objects: () => [] });
    const [scrap] = game.state.players.p1.base.filter(
      (id) => game.state.cards[id]!.defId === "token:Scrap",
    );
    expect(scrap).toBeDefined();
    expect(game.state.cards[scrap!]!.exhausted).toBe(false);
    const before = game.state.runePools.p1.energy;
    activate(game, scrap!);
    expect(game.state.runePools.p1.energy).toBe(before + 1);
    expect(game.state.players.p1.base).not.toContain(scrap);
  });
});

describe("Backwoods Ascetic: when I enter, return a Chaos or Order card from your trash", () => {
  it("returns a Chaos card but cannot pick a Fury card", () => {
    const ascetic = free("Backwoods Ascetic");
    const chaos = { ...dummy("ascetic-chaos", 1), domains: ["chaos"] as never };
    const fury = { ...dummy("ascetic-fury", 1), domains: ["fury"] as never };
    const game = makeGame585(
      { p1: { hand: [ascetic.id, chaos.id, fury.id] } },
      defsOf(ascetic, chaos, fury),
    );
    const [chaosId] = namedIn(game, "p1", "hand", chaos.id);
    const [furyId] = namedIn(game, "p1", "hand", fury.id);
    toTrash(game, chaosId!, "p1");
    toTrash(game, furyId!, "p1");
    game.play(ascetic.id);
    settlePlay(game);
    expect(namedIn(game, "p1", "hand", chaos.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", fury.id)).toHaveLength(1);
  });

  it("does nothing with an empty trash", () => {
    const ascetic = free("Backwoods Ascetic");
    const game = makeGame585({ p1: { hand: [ascetic.id] } }, defsOf(ascetic));
    game.play(ascetic.id);
    settlePlay(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(namedIn(game, "p1", "base", ascetic.id)).toHaveLength(1);
  });
});

describe("Conflicted Conscript: when I enter, pick one", () => {
  it("mode 1: puts a +1 Might counter on itself", () => {
    const unit = free("Conflicted Conscript");
    const game = makeGame585({ p1: { hand: [unit.id] } }, defsOf(unit));
    const base = getMight(game.state, game.defs, game.state.players.p1.hand[0]!, providers);
    game.play(unit.id);
    settlePlay(game, { mode: "0" });
    const [id] = namedIn(game, "p1", "base", unit.id);
    expect(game.state.cards[id!]!.counters?.might).toBe(1);
    expect(mightOf(game, id!)).toBe(base + 1);
  });

  it("mode 2: creates an Ionian token here", () => {
    const unit = free("Conflicted Conscript");
    const game = makeGame585({ p1: { hand: [unit.id] } }, defsOf(unit));
    game.play(unit.id);
    settlePlay(game, { mode: "1" });
    const [id] = namedIn(game, "p1", "base", unit.id);
    expect(game.state.cards[id!]!.counters?.might ?? 0).toBe(0);
    expect(namedIn(game, "p1", "base", "token:Ionian")).toHaveLength(1);
  });

  it("a Might counter leaves with the unit", () => {
    const unit = free("Conflicted Conscript");
    const game = makeGame585({ p1: { hand: [unit.id] } }, defsOf(unit));
    game.play(unit.id);
    settlePlay(game, { mode: "0" });
    const [id] = namedIn(game, "p1", "base", unit.id);
    const trashed = toTrash(game, id!, "p1");
    expect(mightOf(game, trashed)).toBe(game.defs[unit.id]!.might ?? 0);
  });
});

describe("Piltovan Demolisher", () => {
  const demolisher = free("Piltovan Demolisher");

  it("has Deflect 3 and is scripted with a move restriction", () => {
    const game = makeGame585({ p1: { base: [demolisher.id] } }, defsOf(demolisher));
    const [id] = namedIn(game, "p1", "base", demolisher.id);
    expect(hasKeyword(game.state, game.defs, id!, "deflect", providers)).toBe(true);
    expect(CARD_SCRIPTS["Piltovan Demolisher"]!.abilities.length).toBeGreaterThanOrEqual(3);
  });

  it("enters with two Might counters per friendly gear that died this turn", () => {
    const gear = dummy("demolisher-gear", 1);
    const gearDef = { ...gear, type: "gear" as const, might: undefined };
    const game = makeGame585(
      { p1: { hand: [demolisher.id], base: [gearDef.id, gearDef.id] } },
      defsOf(demolisher, gearDef),
    );
    const gears = namedIn(game, "p1", "base", gearDef.id);
    for (const g of gears) toTrash(game, g, "p1");
    game.edit((draft) => {
      draft.turnCounters.gearDied.p1 = 2;
    });
    game.play(demolisher.id);
    settlePlay(game);
    const [id] = namedIn(game, "p1", "base", demolisher.id);
    expect(id).toBeDefined();
    expect(game.state.cards[id!]!.counters?.might ?? 0).toBe(4);
  });

  it("enters with no counters when no gear died", () => {
    const game = makeGame585({ p1: { hand: [demolisher.id] } }, defsOf(demolisher));
    game.play(demolisher.id);
    settlePlay(game);
    const [id] = namedIn(game, "p1", "base", demolisher.id);
    expect(game.state.cards[id!]!.counters?.might ?? 0).toBe(0);
  });

  it("cannot move from a battlefield", () => {
    const game = makeGame585({ p1: { base: [demolisher.id] } }, defsOf(demolisher));
    const [id] = namedIn(game, "p1", "base", demolisher.id);
    placeAt(game, 0, "p1", [id!]);
    const movesOf = (unit: CardInstanceId) =>
      legalIntents(game.state, "p1", game.defs).filter(
        (intent) => intent.type === "standardMove" && JSON.stringify(intent).includes(unit),
      );
    expect(movesOf(id!)).toHaveLength(0);
    // Control: the same unit at its base may move (the restriction is only from battlefields).
    game.edit((draft) => {
      draft.battlefields[0]!.units = draft.battlefields[0]!.units.filter((u) => u !== id);
      draft.players.p1.base.push(id!);
      draft.cards[id!]!.exhausted = false;
    });
    expect(movesOf(id!).length).toBeGreaterThan(0);
  });
});

describe("turn counters: gearDied and tokenDied", () => {
  it("count a Scrap token killed as gear for both", () => {
    const spell = free("Upgrade!!!");
    const game = makeGame585({ p1: { hand: [spell.id] } }, defsOf(spell));
    game.play(spell.id);
    settlePlay(game, { objects: () => [] });
    const [scrap] = game.state.players.p1.base.filter(
      (id) => game.state.cards[id]!.defId === "token:Scrap",
    );
    expect(turnCounterValue(game.state.turnCounters, "tokenDied", "p1")).toBe(0);
    activate(game, scrap!);
    expect(turnCounterValue(game.state.turnCounters, "tokenDied", "p1")).toBe(1);
    expect(turnCounterValue(game.state.turnCounters, "gearDied", "p1")).toBe(1);
    expect(turnCounterValue(game.state.turnCounters, "tokenDied", "p2")).toBe(0);
  });
});

describe("Singed - Mad Chemist: at the end of each turn, if a friendly token died, +1 Might counter", () => {
  const legend = free("Singed - Mad Chemist");
  it("puts a counter on a friendly unit after a token died", () => {
    const unit = dummy("singed-unit", 2);
    const spell = free("Upgrade!!!");
    const game = makeGame585(
      { p1: { legend: legend.id, hand: [spell.id], base: [unit.id] } },
      defsOf(legend, unit, spell),
    );
    const [unitId] = namedIn(game, "p1", "base", unit.id);
    game.play(spell.id);
    settlePlay(game, { objects: () => [] });
    const [scrap] = game.state.players.p1.base.filter(
      (id) => game.state.cards[id]!.defId === "token:Scrap",
    );
    activate(game, scrap!);
    game.apply({ type: "endTurn", seat: "p1" });
    settlePlay(game, { objects: () => [unitId!] });
    expect(game.state.cards[unitId!]!.counters?.might).toBe(1);
  });

  it("does nothing when no token died", () => {
    const unit = dummy("singed-unit", 2);
    const game = makeGame585({ p1: { legend: legend.id, base: [unit.id] } }, defsOf(legend, unit));
    const [unitId] = namedIn(game, "p1", "base", unit.id);
    game.apply({ type: "endTurn", seat: "p1" });
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.cards[unitId!]!.counters?.might ?? 0).toBe(0);
  });
});

describe("Upgrade!!!: two ready Scrap, then any number of gear become 3 Might units this turn", () => {
  it("creates two ready Scrap tokens", () => {
    const spell = free("Upgrade!!!");
    const game = makeGame585({ p1: { hand: [spell.id] } }, defsOf(spell));
    game.play(spell.id);
    settlePlay(game, { objects: () => [] });
    const scraps = game.state.players.p1.base.filter(
      (id) => game.state.cards[id]!.defId === "token:Scrap",
    );
    expect(scraps).toHaveLength(2);
    for (const id of scraps) expect(game.state.cards[id]!.exhausted).toBe(false);
  });

  it("turns chosen gear into 3 Might units until the end of the turn", () => {
    const spell = free("Upgrade!!!");
    const seal = free("Wanderer's Seal");
    const game = makeGame585({ p1: { hand: [spell.id], base: [seal.id] } }, defsOf(spell, seal));
    const [sealId] = namedIn(game, "p1", "base", seal.id);
    game.play(spell.id);
    settlePlay(game, { objects: (options) => options.filter((id) => id === sealId) });
    expect(mightOf(game, sealId!)).toBe(3);
  });
});

describe("token scripts", () => {
  const NAMES = [
    "Baron Pit",
    "Bird",
    "Bird // Bomb",
    "Bird // Buff",
    "Bird // Recruit",
    "Bomb // Gold",
    "Brush",
    "Buff",
    "Buff // Recruit",
    "Empowered // Recruit",
    "Gold // Mech",
    "Mech",
    "Mech // Empowered",
    "Mech // Recruit",
    "Reflection",
    "XP Tracker",
  ];
  it.each(NAMES)("%s has a script", (name) => {
    expect(Object.hasOwn(CARD_SCRIPTS, name)).toBe(true);
  });
});
