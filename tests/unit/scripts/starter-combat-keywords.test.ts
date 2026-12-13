import { describe, expect, it } from "vitest";
import { findCatalogCard } from "@/lib/sim/cards/catalog";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import {
  applyIntent,
  DEFAULT_RULES,
  getMight,
  hashState,
  keywordsOf,
  projectState,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { BASIC_RUNE_SCRIPTS, CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { DARING_PORO } from "@/lib/sim/scripts/cards/daring-poro";
import { GAREN_RUGGED } from "@/lib/sim/scripts/cards/garen-rugged";
import { PETTY_OFFICER } from "@/lib/sim/scripts/cards/petty-officer";
import { VANGUARD_ATTENDANT } from "@/lib/sim/scripts/cards/vanguard-attendant";
import { scenario } from "./harness";

/**
 * Starter lot #100: units with no text and with only combat/entry keywords
 * ([Assault N], [Shield N], "I enter ready."). The printed text is the catalog's;
 * the scenarios use the real intents (playCard, standardMove, passFocus).
 */
const LOT = [GAREN_RUGGED, DARING_PORO, PETTY_OFFICER, VANGUARD_ATTENDANT];
const scripts = [...BASIC_RUNE_SCRIPTS, ...LOT];

const def = (name: string) => toCardDefinition(findCatalogCard(name)!, CARD_OVERRIDES, {});
const rugged = def("Garen - Rugged");
const poro = def("Daring Poro");
const officer = def("Petty Officer");
const attendant = def("Vanguard Attendant");
const sergeant = def("Vanguard Sergeant");
const rune = def("Order Rune");
const bodyRune = def("Body Rune");
const defs = Object.fromEntries(
  [rugged, poro, officer, attendant, sergeant, rune, bodyRune].map((card) => [card.id, card]),
);

const providers = DEFAULT_RULES.effectProviders;
const exhaust = (runeId: string) => ({ runeId, ability: "exhaust" as const });

/**
 * p1's units (ready, in the Base) move to the first battlefield, held by p2 with its
 * `defenders`: a Combat Showdown opens. Returns the game and the card ids of each side.
 */
function combatOf(attackerIds: string[], defenderIds: string[]) {
  const game = scenario({ p1: { base: attackerIds }, p2: { base: defenderIds } }, defs, scripts);
  const attackers = [...game.state.players.p1.base];
  const defenders = [...game.state.players.p2.base];
  const field = game.state.battlefields[0]!.card;
  game.edit((draft) => {
    draft.players.p2.base = [];
    draft.battlefields[0]!.units.push(...defenders);
    draft.battlefields[0]!.controller = "p2";
  });
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: attackers,
    destination: { kind: "battlefield", id: field },
  });
  return { game, attackers, defenders };
}

type Combat = ReturnType<typeof combatOf>;

const mightOf = (game: Combat["game"], id: CardInstanceId) =>
  getMight(game.state, game.defs, id, providers);

/** Both players pass Focus: the Showdown closes and the Combat Damage Step asks the Attacker. */
function damageStep({ game }: Combat) {
  game.apply({ type: "passFocus", seat: "p1" });
  game.apply({ type: "passFocus", seat: "p2" });
  const decision = game.state.pendingDecision!;
  expect(decision).toMatchObject({ kind: "assignCombatDamage", seat: "p1" });
  const [option] = decision.options as unknown as {
    total: number;
    targets: { id: string; lethalRemaining: number | null }[];
  }[];
  return option!;
}

describe("the lot's scripts", () => {
  it("pass buildScriptMap and are registered by name", () => {
    expect(Object.keys(buildScriptMap(LOT)).sort()).toEqual(
      ["Daring Poro", "Garen - Rugged", "Petty Officer", "Vanguard Attendant"].sort(),
    );
    for (const { name } of LOT) expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
  });

  it("make toCardDefinition carry the printed keywords", () => {
    const definition = toCardDefinition(findCatalogCard("Garen - Rugged")!);
    expect(definition.keywords).toEqual([
      { id: "assault", value: 2 },
      { id: "shield", value: 2 },
    ]);
    expect(toCardDefinition(findCatalogCard("Vanguard Attendant")!).abilities).toHaveLength(1);
    expect(toCardDefinition(findCatalogCard("Vanguard Sergeant")!).abilities).toBeUndefined();
  });
});

describe("Garen - Rugged: [Assault 2], [Shield 2]", () => {
  it("is played to the Base for its cost, with both keywords", () => {
    const game = scenario(
      { p1: { hand: [rugged.id], runes: Array<string>(7).fill(bodyRune.id) } },
      defs,
      scripts,
    );
    const runes = game.state.players.p1.base;
    game.play(rugged.id, {
      payWith: [...runes.slice(0, 6).map(exhaust), { runeId: runes[6]!, ability: "recycle" }],
    });
    game.passBoth();
    const played = game.state.players.p1.base.at(-1)!;
    expect(game.state.cards[played]!.defId).toBe(rugged.id);
    expect(keywordsOf(game.state, game.defs, played, providers)).toEqual([
      { id: "assault", value: 2 },
      { id: "shield", value: 2 },
    ]);
  });

  it("outside Combat it has its printed Might", () => {
    const game = scenario({ p1: { base: [rugged.id] } }, defs, scripts);
    const [unit] = game.state.players.p1.base;
    expect(getMight(game.state, game.defs, unit!, providers)).toBe(5);
  });

  it("attacking, it sums +2 Might in the Combat Damage Step", () => {
    const combat = combatOf([rugged.id], [sergeant.id, sergeant.id]);
    expect(mightOf(combat.game, combat.attackers[0]!)).toBe(7);
    expect(damageStep(combat).total).toBe(7);
  });

  it("defending, it sums +2 Might: the Attacker needs 7 for lethal", () => {
    const combat = combatOf([sergeant.id], [rugged.id, sergeant.id]);
    const [shielded] = combat.defenders;
    expect(mightOf(combat.game, shielded!)).toBe(7);
    expect(mightOf(combat.game, combat.attackers[0]!)).toBe(4);
    const { targets } = damageStep(combat);
    expect(targets.find((target) => target.id === shielded)).toMatchObject({ lethalRemaining: 7 });
  });
});

describe.each([
  { card: poro, energy: 2, printed: 2 },
  { card: officer, energy: 5, printed: 5 },
])("$card.name: [Assault]", ({ card, energy, printed }) => {
  it("plays to the Base exhausted with its printed Might", () => {
    const { game, played } = playFrom(card, energy);
    expect(played.exhausted).toBe(true);
    expect(mightOf(game, played.id)).toBe(printed);
  });

  it("has the keyword with the default value of 1", () => {
    const game = scenario({ p1: { base: [card.id] } }, defs, scripts);
    const [unit] = game.state.players.p1.base;
    expect(keywordsOf(game.state, game.defs, unit!, providers)).toEqual([
      { id: "assault", value: 1 },
    ]);
    expect(getMight(game.state, game.defs, unit!, providers)).toBe(printed);
  });

  it("attacking, it has +1 Might in the Combat Damage Step", () => {
    const combat = combatOf([card.id], [sergeant.id, sergeant.id]);
    expect(mightOf(combat.game, combat.attackers[0]!)).toBe(printed + 1);
    expect(damageStep(combat).total).toBe(printed + 1);
  });

  it("defending, it has its printed Might", () => {
    const combat = combatOf([sergeant.id], [card.id, sergeant.id]);
    expect(mightOf(combat.game, combat.defenders[0]!)).toBe(printed);
    const { targets } = damageStep(combat);
    expect(targets.find((target) => target.id === combat.defenders[0])).toMatchObject({
      lethalRemaining: printed,
    });
  });
});

function playFrom(card: typeof attendant, runes: number, power = 0) {
  const game = scenario(
    { p1: { hand: [card.id], runes: Array<string>(runes).fill(rune.id) } },
    defs,
    scripts,
  );
  const ids = game.state.players.p1.base;
  game.play(card.id, {
    payWith: [
      ...ids.slice(0, runes - power).map(exhaust),
      ...ids.slice(runes - power).map((runeId) => ({ runeId, ability: "recycle" as const })),
    ],
  });
  game.passBoth();
  const played = game.state.players.p1.base.find((id) => game.state.cards[id]!.defId === card.id);
  return { game, played: game.state.cards[played!]! };
}

describe("Vanguard Attendant: I enter ready.", () => {
  it("keeps its identity hidden from the opponent while in hand", () => {
    const game = scenario({ p1: { hand: [attendant.id] } }, defs, scripts);
    const opponent = projectState(game.state, "p2");
    expect(opponent.players.p1.hand).toHaveLength(1);
    expect(Object.values(opponent.cards).map(({ defId }) => defId)).not.toContain(attendant.id);
  });

  it("enters ready in the Base, where a unit with no text enters exhausted", () => {
    const withText = playFrom(attendant, 7, 1);
    expect(withText.played).toMatchObject({ exhausted: false });
    const without = playFrom(sergeant, 4);
    expect(without.played).toMatchObject({ exhausted: true });
  });

  it("is ready to move the turn it is played", () => {
    const { game, played } = playFrom(attendant, 7, 1);
    const field = game.state.battlefields[0]!.card;
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [played.id],
      destination: { kind: "battlefield", id: field },
    });
    expect(game.state.battlefields[0]!.units).toContain(played.id);
  });

  it("replays to the same state", () => {
    const game = scenario(
      { p1: { hand: [attendant.id], runes: Array<string>(7).fill(rune.id) } },
      defs,
      scripts,
    );
    const initialState = game.state;
    const runes = initialState.players.p1.base;
    const { intent } = game.play(attendant.id, {
      payWith: [...runes.slice(0, 6).map(exhaust), { runeId: runes[6]!, ability: "recycle" }],
    });
    const replayed = applyIntent(initialState, intent, game.defs).state;
    expect(hashState(replayed)).toBe(hashState(game.state));
    const played = replayed.players.p1.base
      .map((id) => replayed.cards[id])
      .find((card) => card?.defId === attendant.id);
    expect(played).toMatchObject({ exhausted: false });
  });
});

describe("Vanguard Sergeant: no text, no script", () => {
  it("has no script and plays to the Base with its printed Might", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Vanguard Sergeant")).toBe(false);
    const game = scenario(
      { p1: { hand: [sergeant.id], runes: Array<string>(4).fill(rune.id) } },
      defs,
      scripts,
    );
    game.play(sergeant.id, { payWith: game.state.players.p1.base.map(exhaust) });
    game.passBoth();
    const played = game.state.players.p1.base.at(-1)!;
    expect(game.state.cards[played]!.defId).toBe(sergeant.id);
    expect(getMight(game.state, game.defs, played, providers)).toBe(4);
    expect(keywordsOf(game.state, game.defs, played, providers)).toEqual([]);
  });
});
