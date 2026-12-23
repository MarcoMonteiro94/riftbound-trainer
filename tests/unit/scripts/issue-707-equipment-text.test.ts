import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import {
  DEFAULT_RULES,
  hasKeyword,
  keywordValue,
  type CardInstanceId,
  type KeywordId,
} from "@/lib/sim/engine";
import {
  answer,
  becomeField,
  conquerWith,
  defsOf,
  free,
  makeGame,
  mightOf,
  namedIn,
  placeAt,
  resolveAll,
  rune,
  settle,
  type Game,
} from "./lot-336/helpers";

const providers = DEFAULT_RULES.effectProviders;
const bearer = free("Vanguard Sergeant");
const other = bearer;
const foe = free("Pouty Poro");
const gust = free("Gust");
const probe = (name: string): CardDefinition => ({
  id: name,
  name,
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
});
const killProbe = probe("Kill Probe");
const hitProbe = probe("Hit Probe");
const chooseUnit = (effect: object) => ({
  name: "",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
      effect,
    ],
  },
});
const PROBE_SCRIPTS = [
  { ...chooseUnit({ kind: "kill", target: { bound: "target" } }), name: "Kill Probe" },
  { ...chooseUnit({ kind: "deal", target: { bound: "target" }, amount: 1 }), name: "Hit Probe" },
];

const GEAR = [
  "Warmog's Armor",
  "Boneshiver",
  "Cull",
  "Doran's Ring",
  "Eye of the Herald",
  "Forgefire Cape",
  "Last Rites",
  "Pendulum Blade",
  "Recurve Bow",
  "Trinity Force",
  "World Atlas",
  "Sacred Shears",
  "Blighted Battleaxe",
  "Cloth Armor",
  "Doran's Shield",
  "Boots of Swiftness",
  "Hexdrinker",
  "Serrated Dirk",
  "Hunter's Machete",
  "Hand Hammer",
  "Rabadon's Deathcrown",
].map(free);
const gearDef = (name: string) => GEAR.find((card) => card.name === name)!;
const defs = (...extra: ReturnType<typeof free>[]) =>
  defsOf(bearer, foe, gust, rune, killProbe, hitProbe, ...GEAR, ...extra);

/** p1 with `gear` attached to `bearer` in the Base (Equip's payment is not what is under test). */
function equipped(gearName: string, setup: { p2Base?: string[]; hand?: string[] } = {}) {
  const gear = gearDef(gearName);
  const game = makeGame(
    {
      p1: {
        base: [bearer.id, bearer.id, gear.id],
        hand: setup.hand ?? [],
        mainDeck: Array<string>(6).fill(gust.id),
        runeDeck: Array<string>(4).fill(rune.id),
      },
      p2: { base: setup.p2Base ?? [], mainDeck: Array<string>(6).fill(gust.id) },
    },
    defs(),
    PROBE_SCRIPTS,
  );
  const [unit] = namedIn(game, "p1", "base", bearer.id);
  const [attachment] = namedIn(game, "p1", "base", gear.id);
  attach(game, attachment!, unit!);
  return { game, unit: unit!, gear: attachment! };
}

function attach(game: Game, gearId: CardInstanceId, unitId: CardInstanceId) {
  game.edit((draft) => {
    draft.cards[gearId]!.attachedTo = unitId;
    (draft.cards[unitId]!.attachments ??= []).push(gearId);
  });
}

function holdTurn(game: Game, unit: CardInstanceId) {
  becomeField(game, 0, "Vanguard Sergeant", "p1");
  placeAt(game, 0, "p1", [unit]);
  game.apply({ type: "endTurn", seat: "p1" });
  settle(game);
  game.apply({ type: "endTurn", seat: "p2" });
  settle(game);
  resolveAll(game);
}

describe("#707: the printed effect of attached Equipment is applied to the equipped unit", () => {
  it("Warmog's Armor: when I conquer, buff me", () => {
    const { game, unit } = equipped("Warmog's Armor");
    const before = mightOf(game, unit);
    conquerWith(game, [unit]);
    resolveAll(game);
    expect(mightOf(game, unit)).toBe(before + 1);
  });

  it("Warmog's Armor does nothing for a unit without it", () => {
    const { game } = equipped("Warmog's Armor");
    const free1 = namedIn(game, "p1", "base", other.id)[1];
    const before = mightOf(game, free1!);
    conquerWith(game, [free1!]);
    resolveAll(game);
    expect(mightOf(game, free1!)).toBe(before);
  });

  it("Cloth Armor: Shield 2", () => {
    const { game, unit } = equipped("Cloth Armor");
    expect(hasKeyword(game.state, game.defs, unit, "shield", providers)).toBe(true);
    expect(keywordValue(game.state, game.defs, unit, "shield", providers)).toBe(2);
  });

  it.each([
    ["Doran's Shield", "tank"],
    ["Boots of Swiftness", "ganking"],
    ["Hexdrinker", "deflect"],
    ["Hunter's Machete", "hunt"],
    ["Serrated Dirk", "assault"],
  ] as [string, KeywordId][])("%s grants [%s] to the equipped unit only", (name, keyword) => {
    const { game, unit } = equipped(name);
    const bystander = namedIn(game, "p1", "base", other.id)[1];
    expect(hasKeyword(game.state, game.defs, unit, keyword, providers)).toBe(true);
    expect(hasKeyword(game.state, game.defs, bystander!, keyword, providers)).toBe(false);
  });

  it("Serrated Dirk: Assault 2", () => {
    const { game, unit } = equipped("Serrated Dirk");
    expect(keywordValue(game.state, game.defs, unit, "assault", providers)).toBe(2);
  });

  it("the keyword goes away when the Equipment is unattached", () => {
    const { game, unit, gear } = equipped("Doran's Shield");
    game.edit((draft) => {
      delete draft.cards[gear]!.attachedTo;
      draft.cards[unit]!.attachments = [];
    });
    expect(hasKeyword(game.state, game.defs, unit, "tank", providers)).toBe(false);
  });

  it("Trinity Force: when I hold, score 1 point", () => {
    const { game, unit } = equipped("Trinity Force");
    holdTurn(game, unit);
    expect(game.state.players.p1.points).toBe(2);
  });

  it("without Trinity Force a hold scores only the hold point", () => {
    const game = makeGame(
      {
        p1: { base: [bearer.id], mainDeck: Array<string>(6).fill(gust.id) },
        p2: { mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs(),
    );
    const [unit] = namedIn(game, "p1", "base", bearer.id);
    holdTurn(game, unit!);
    expect(game.state.players.p1.points).toBe(1);
  });

  it("World Atlas: when I hold, play two Gold gear tokens exhausted", () => {
    const { game, unit } = equipped("World Atlas");
    holdTurn(game, unit);
    const golds = game.state.players.p1.base.filter(
      (id) => game.defs[game.state.cards[id]!.defId]?.name === "Gold",
    );
    expect(golds).toHaveLength(2);
    expect(golds.every((id) => game.state.cards[id]!.exhausted)).toBe(true);
  });

  it("Cull: when I conquer, play a Gold gear token exhausted", () => {
    const { game, unit } = equipped("Cull");
    conquerWith(game, [unit]);
    resolveAll(game);
    const golds = game.state.players.p1.base.filter(
      (id) => game.defs[game.state.cards[id]!.defId]?.name === "Gold",
    );
    expect(golds).toHaveLength(1);
    expect(game.state.cards[golds[0]!]!.exhausted).toBe(true);
  });

  it("Boneshiver: when I conquer, channel 1 rune exhausted", () => {
    const { game, unit } = equipped("Boneshiver");
    const runesBefore = game.state.players.p1.runeDeck.length;
    conquerWith(game, [unit]);
    resolveAll(game);
    expect(game.state.players.p1.runeDeck).toHaveLength(runesBefore - 1);
  });

  it("Doran's Ring: when I conquer, discard 1, then draw 1", () => {
    const { game, unit } = equipped("Doran's Ring", { hand: [gust.id, gust.id] });
    const handBefore = game.state.players.p1.hand.length;
    const trashBefore = game.state.players.p1.trash.length;
    conquerWith(game, [unit]);
    settle(game);
    if (game.state.pendingDecision !== null) {
      game.decide([game.state.players.p1.hand[0]!]);
    }
    resolveAll(game);
    expect(game.state.players.p1.hand).toHaveLength(handBefore);
    expect(game.state.players.p1.trash.length).toBe(trashBefore + 1);
  });

  it("Pendulum Blade: when I move to a battlefield, +2 Might this turn", () => {
    const { game, unit } = equipped("Pendulum Blade");
    const before = mightOf(game, unit);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    resolveAll(game);
    expect(mightOf(game, unit)).toBe(before + 2);
  });

  it("Eye of the Herald: when I move, play a 1 Might Recruit unit token here", () => {
    const { game, unit } = equipped("Eye of the Herald");
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    resolveAll(game);
    const here = game.state.battlefields[0]!.units;
    expect(here).toHaveLength(2);
    expect(here.map((id) => game.defs[game.state.cards[id]!.defId]?.name)).toContain("Recruit");
  });

  it("Recurve Bow: when I attack, deal 2 to an enemy unit here", () => {
    const { game, unit } = equipped("Recurve Bow", { p2Base: [foe.id] });
    const [target] = namedIn(game, "p2", "base", foe.id);
    placeAt(game, 0, "p2", [target!]);
    // Pouty Poro has [Deflect]: the trigger choosing it costs one Power (#1388).
    game.edit((draft) => {
      draft.runePools.p1.power.fury = 1;
    });
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    settle(game);
    if (game.state.pendingDecision?.kind === "yesNo") game.decide(true);
    resolveAll(game);
    const card = game.state.cards[target!];
    expect(card === undefined || card.damage >= 2).toBe(true);
  });

  it("Hand Hammer: +2 Might while at a battlefield with exactly one other unit you control", () => {
    const { game, unit } = equipped("Hand Hammer");
    const mate = namedIn(game, "p1", "base", other.id)[1];
    const base = mightOf(game, unit);
    placeAt(game, 0, "p1", [unit]);
    expect(mightOf(game, unit)).toBe(base);
    placeAt(game, 0, "p1", [mate!]);
    expect(mightOf(game, unit)).toBe(base + 2);
  });

  it("Forgefire Cape: when I attack, deal 2 to all enemy units here", () => {
    const { game, unit } = equipped("Forgefire Cape", { p2Base: [foe.id, foe.id] });
    const foes = namedIn(game, "p2", "base", foe.id);
    placeAt(game, 0, "p2", foes);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    resolveAll(game);
    // Pouty Poro has 2 Might: two damage from the Cape kills both before combat damage.
    for (const id of foes) expect(game.state.cards[id]).toBeUndefined();
    expect(game.state.cards[unit]!.damage).toBe(0);
  });

  it("Sacred Shears: [Deathknell] — draw 1", () => {
    const { game, unit } = equipped("Sacred Shears", { hand: [killProbe.id] });
    expect(hasKeyword(game.state, game.defs, unit, "deathknell", providers)).toBe(true);
    const handBefore = game.state.players.p1.hand.length;
    game.play(killProbe.id);
    answer(game, [unit]);
    resolveAll(game);
    expect(game.state.cards[unit]).toBeUndefined();
    // The Probe left the hand and Deathknell drew 1.
    expect(game.state.players.p1.hand).toHaveLength(handBefore);
  });

  it("Rabadon's Deathcrown: the controller's spells deal 3 Bonus Damage", () => {
    const { game } = equipped("Rabadon's Deathcrown", { p2Base: [bearer.id], hand: [hitProbe.id] });
    const [target] = namedIn(game, "p2", "base", bearer.id);
    game.play(hitProbe.id);
    answer(game, [target!]);
    resolveAll(game);
    // Vanguard Sergeant has 4 Might: 1 + 3 Bonus Damage kills it.
    expect(game.state.cards[target!]).toBeUndefined();
  });

  it("without Rabadon's Deathcrown the same spell deals only 1", () => {
    const game = makeGame(
      {
        p1: { base: [bearer.id], hand: [hitProbe.id], mainDeck: Array<string>(6).fill(gust.id) },
        p2: { base: [bearer.id], mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs(),
      PROBE_SCRIPTS,
    );
    const [target] = namedIn(game, "p2", "base", bearer.id);
    game.play(hitProbe.id);
    answer(game, [target!]);
    resolveAll(game);
    expect(game.state.cards[target!]!.damage).toBe(1);
  });

  it("Last Rites: when I conquer, you may play a unit from your trash", () => {
    const { game, unit } = equipped("Last Rites");
    const [dead] = namedIn(game, "p1", "base", bearer.id).slice(1);
    game.edit((draft) => {
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== dead);
      draft.players.p1.trash.push(dead!);
    });
    conquerWith(game, [unit]);
    settle(game);
    answer(game, true);
    settle(game);
    if (game.state.pendingDecision !== null) answer(game, [dead!]);
    resolveAll(game);
    // Played from the trash it comes back as a new object, in the Base.
    expect(game.state.players.p1.trash).not.toContain(dead);
    expect(namedIn(game, "p1", "base", bearer.id)).toHaveLength(1);
  });

  it("Last Rites: declined, the unit stays in the trash", () => {
    const { game, unit } = equipped("Last Rites");
    const [dead] = namedIn(game, "p1", "base", bearer.id).slice(1);
    game.edit((draft) => {
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== dead);
      draft.players.p1.trash.push(dead!);
    });
    conquerWith(game, [unit]);
    settle(game);
    answer(game, false);
    resolveAll(game);
    expect(game.state.players.p1.trash).toContain(dead);
  });

  it("Blighted Battleaxe: at the end of my turn, if I didn't conquer, unattach this and deal 4 to me", () => {
    const { game, unit, gear } = equipped("Blighted Battleaxe");
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    resolveAll(game);
    expect(game.state.cards[gear]!.attachedTo).toBeUndefined();
    // Vanguard Sergeant has 4 Might: 4 damage kills it.
    expect(game.state.cards[unit]).toBeUndefined();
  });

  it("Blighted Battleaxe: stays attached when I conquered this turn", () => {
    const { game, unit, gear } = equipped("Blighted Battleaxe");
    conquerWith(game, [unit]);
    resolveAll(game);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    resolveAll(game);
    expect(game.state.cards[gear]!.attachedTo).toBe(unit);
    expect(game.state.cards[unit]!.damage).toBe(0);
  });
});
