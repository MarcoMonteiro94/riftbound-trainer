import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  getMight,
  hasKeyword,
  keywordsOf,
  type CardInstanceId,
} from "@/lib/sim/engine";
import {
  defsOf,
  driveWith,
  free,
  namedIn,
  placeAt,
  resolveAll,
  setPool,
  settlePlay,
  makeGame553,
} from "./helpers";
import { dummy } from "../lot-344/helpers";

const providers = DEFAULT_RULES.effectProviders;
const keywordValueOf = (
  game: ReturnType<typeof makeGame553>,
  id: CardInstanceId,
  keyword: string,
) =>
  keywordsOf(game.state, game.defs, id, providers).find((instance) => instance.id === keyword)
    ?.value;

describe("War Scout: [Accelerate]. When you play me, give a unit +2 Might this turn.", () => {
  it("gives a chosen unit +2 Might this turn", () => {
    const scout = free("War Scout");
    const target = dummy("scout-target", 2);
    const game = makeGame553(
      { p1: { hand: [scout.id], base: [target.id] } },
      defsOf(scout, target),
    );
    const [unitId] = namedIn(game, "p1", "base", target.id);
    game.play(scout.id);
    settlePlay(game, { objects: () => [unitId!] });
    expect(getMight(game.state, game.defs, unitId!, providers)).toBe(4);
  });
});

describe("Mordekaiser - Twice Slain: [Accelerate], [Assault 3], once per turn kill a friendly unit to survive instead.", () => {
  it("replaces its death by killing another friendly unit, healing, exhausting and recalling", () => {
    const mordekaiser = free("Mordekaiser - Twice Slain");
    const ally = dummy("morde-ally", 2);
    const vengeance = free("Vengeance");
    const defs = defsOf(mordekaiser, ally, vengeance);
    const game = makeGame553(
      {
        p1: { hand: [vengeance.id, vengeance.id], base: [mordekaiser.id, ally.id] },
      },
      defs,
    );
    const [mordeId] = namedIn(game, "p1", "base", mordekaiser.id);
    expect(keywordValueOf(game, mordeId!, "assault")).toBe(3);

    game.play(vengeance.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [mordeId!];
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.cards[mordeId!]?.exhausted).toBe(true);
    expect(namedIn(game, "p1", "base", mordekaiser.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", ally.id)).toHaveLength(1);

    // Once each turn: the second death is not replaced.
    game.play(vengeance.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [mordeId!];
      if (decision.kind === "yesNo") return false;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "trash", mordekaiser.id)).toHaveLength(1);
  });
});

describe("Brawl: [Action]. Give a unit [Assault] this turn equal to its Might.", () => {
  it("grants Assault equal to the chosen unit's Might", () => {
    const brawl = free("Brawl");
    const unit = dummy("brawler", 4);
    const game = makeGame553({ p1: { hand: [brawl.id], base: [unit.id] } }, defsOf(brawl, unit));
    const [unitId] = namedIn(game, "p1", "base", unit.id);
    game.play(brawl.id);
    settlePlay(game, { objects: () => [unitId!] });
    expect(keywordValueOf(game, unitId!, "assault")).toBe(4);
    expect(hasKeyword(game.state, game.defs, unitId!, "assault", providers)).toBe(true);
  });
});

describe("Lost to the Sands: [Action]. Choose one — deal 4 to a unit at a battlefield, or kill a gear.", () => {
  it("deals 4 to a unit at a battlefield", () => {
    const spell = free("Lost to the Sands");
    const enemy = dummy("sands-enemy", 5);
    const game = makeGame553(
      { p1: { hand: [spell.id] }, p2: { base: [enemy.id] } },
      defsOf(spell, enemy),
    );
    const [enemyId] = namedIn(game, "p2", "base", enemy.id);
    placeAt(game, 0, "p2", [enemyId!]);
    game.play(spell.id);
    settlePlay(game, { mode: "0", objects: () => [enemyId!] });
    expect(game.state.cards[enemyId!]!.damage).toBe(4);
  });

  it("kills a gear", () => {
    const spell = free("Lost to the Sands");
    const gear = free("Runeblade Anvil");
    const game = makeGame553({ p1: { hand: [spell.id], base: [gear.id] } }, defsOf(spell, gear));
    const [gearId] = namedIn(game, "p1", "base", gear.id);
    game.play(spell.id);
    settlePlay(game, { mode: "1", objects: () => [gearId!] });
    expect(namedIn(game, "p1", "trash", gear.id)).toHaveLength(1);
  });
});

describe("Scorched Earth: [Action]. Deal 5 damage split among units at a single battlefield.", () => {
  it("splits 5 among units at the chosen battlefield only", () => {
    const spell = free("Scorched Earth");
    const a = dummy("scorch-a", 4);
    const b = dummy("scorch-b", 4);
    const away = dummy("scorch-away", 4);
    const game = makeGame553(
      { p1: { hand: [spell.id] }, p2: { base: [a.id, b.id, away.id] } },
      defsOf(spell, a, b, away),
    );
    const [aId] = namedIn(game, "p2", "base", a.id);
    const [bId] = namedIn(game, "p2", "base", b.id);
    const [awayId] = namedIn(game, "p2", "base", away.id);
    placeAt(game, 0, "p2", [aId!, bId!]);
    placeAt(game, 1, "p2", [awayId!]);
    const bf0 = game.state.battlefields[0]!.card;
    game.play(spell.id);
    settlePlay(game, { objects: (options) => (options.includes(bf0) ? [bf0] : [...options]) });
    const dmg = (id: string) => game.state.cards[id as never]?.damage ?? 0;
    expect(dmg(aId!) + dmg(bId!)).toBe(5);
    expect(dmg(awayId!)).toBe(0);
  });
});

describe("Ekko - Revolutionary: I enter ready, [Assault]; [Action] discard 1, [1][fury] to banish and replay me to base.", () => {
  it("banishes itself and plays it again to base ignoring its cost", () => {
    const ekko = free("Ekko - Revolutionary");
    const fodder = dummy("ekko-fodder", 1);
    const game = makeGame553({ p1: { hand: [ekko.id, fodder.id] } }, defsOf(ekko, fodder));
    game.play(ekko.id);
    resolveAll(game);
    const [ekkoId] = namedIn(game, "p1", "base", ekko.id);
    expect(game.state.cards[ekkoId!]!.exhausted).toBe(false);
    setPool(game, 1, { fury: 1 });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: ekkoId!,
      abilityId: "banishAndReplay",
    });
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [game.state.players.p1.hand[0]!];
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "trash", fodder.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", ekko.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "banishment", ekko.id)).toHaveLength(0);
  });
});

describe("Banner of Conquest: [Deploy]. Friendly units here have [Assault].", () => {
  it("grants Assault to friendly units at its battlefield only", () => {
    const banner = free("Banner of Conquest");
    const ally = dummy("banner-ally", 2);
    const away = dummy("banner-away", 2);
    const enemy = dummy("banner-enemy", 2);
    const defs = defsOf(banner, ally, away, enemy);
    const game = makeGame553(
      { p1: { base: [banner.id, ally.id, away.id] }, p2: { base: [enemy.id] } },
      defs,
    );
    const [bannerId] = namedIn(game, "p1", "base", banner.id);
    const [allyId] = namedIn(game, "p1", "base", ally.id);
    const [awayId] = namedIn(game, "p1", "base", away.id);
    const [enemyId] = namedIn(game, "p2", "base", enemy.id);
    placeAt(game, 0, "p1", [bannerId!, allyId!]);
    game.edit((draft) => {
      draft.battlefields[0]!.gear.push(bannerId!);
      draft.battlefields[0]!.units = draft.battlefields[0]!.units.filter((id) => id !== bannerId);
      draft.battlefields[0]!.units.push(enemyId!);
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== bannerId);
      draft.players.p2.base = draft.players.p2.base.filter((id) => id !== enemyId);
    });
    expect(hasKeyword(game.state, game.defs, allyId!, "assault", providers)).toBe(true);
    expect(hasKeyword(game.state, game.defs, enemyId!, "assault", providers)).toBe(false);
    expect(hasKeyword(game.state, game.defs, awayId!, "assault", providers)).toBe(false);
  });
});

describe("Detonation Amplifier: [Deploy], may kill another friendly unit or gear to draw 1; friendly Deathknell here triggers an extra time.", () => {
  it("draws 1 only when it kills another friendly permanent", () => {
    const amplifier = free("Detonation Amplifier");
    const fodder = dummy("amp-fodder", 1);
    const deck = Array.from({ length: 4 }, (_, i) => dummy(`amp-deck-${i}`, 1));
    const defs = defsOf(amplifier, fodder, ...deck);
    const game = makeGame553(
      { p1: { hand: [amplifier.id], base: [fodder.id], mainDeck: [deck[0]!.id] } },
      defs,
    );
    const [fodderId] = namedIn(game, "p1", "base", fodder.id);
    const bf = game.state.battlefields[0]!.card;
    game.play(amplifier.id, { location: { kind: "battlefield", id: bf } });
    settlePlay(game, { yes: true, objects: () => [fodderId!] });
    expect(namedIn(game, "p1", "trash", fodder.id)).toHaveLength(1);
    expect(game.state.players.p1.hand).toHaveLength(1);
  });

  it("draws 1 only when the kill happens: Guardian Angel replacing it draws nothing", () => {
    const amplifier = free("Detonation Amplifier");
    const angel = free("Guardian Angel");
    const fodder = dummy("amp-angel-fodder", 2);
    const drawn = dummy("amp-angel-drawn", 1);
    const defs = defsOf(amplifier, angel, fodder, drawn);

    const saved = makeGame553(
      {
        p1: { hand: [amplifier.id], base: [fodder.id, angel.id], mainDeck: [drawn.id] },
      },
      defs,
    );
    const [gear] = namedIn(saved, "p1", "base", angel.id);
    const [equipped] = namedIn(saved, "p1", "base", fodder.id);
    saved.edit((draft) => {
      draft.runePools.p1.power.calm = 1;
    });
    saved.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "kw:equip:0",
    });
    if (saved.state.pendingDecision !== null) saved.decide([equipped!]);
    resolveAll(saved);
    expect(saved.state.cards[gear!]!.attachedTo).toBe(equipped);
    const bf = saved.state.battlefields[0]!.card;
    saved.play(amplifier.id, { location: { kind: "battlefield", id: bf } });
    settlePlay(saved, { yes: true, objects: () => [equipped!] });
    expect(namedIn(saved, "p1", "base", fodder.id)).toHaveLength(1);
    expect(namedIn(saved, "p1", "trash", angel.id)).toHaveLength(1);
    expect(namedIn(saved, "p1", "hand", drawn.id)).toHaveLength(0);

    const killed = makeGame553(
      { p1: { hand: [amplifier.id], base: [fodder.id], mainDeck: [drawn.id] } },
      defsOf(amplifier, fodder, drawn),
    );
    const [only] = namedIn(killed, "p1", "base", fodder.id);
    const field = killed.state.battlefields[0]!.card;
    killed.play(amplifier.id, { location: { kind: "battlefield", id: field } });
    settlePlay(killed, { yes: true, objects: () => [only!] });
    expect(namedIn(killed, "p1", "trash", fodder.id)).toHaveLength(1);
    expect(namedIn(killed, "p1", "hand", drawn.id)).toHaveLength(1);
  });

  it("makes a friendly Deathknell at its battlefield trigger twice", () => {
    const amplifier = free("Detonation Amplifier");
    const spell = free("Lost to the Sands");
    const enemy = dummy("amp-enemy", 6);
    const game = makeGame553(
      {
        p1: { hand: [spell.id], base: [amplifier.id, "token:Bomb"] },
        p2: { base: [enemy.id] },
      },
      defsOf(spell, amplifier, enemy),
    );
    const [ampId] = namedIn(game, "p1", "base", amplifier.id);
    const [bombId] = namedIn(game, "p1", "base", "token:Bomb");
    const [enemyId] = namedIn(game, "p2", "base", enemy.id);
    placeAt(game, 0, "p1", [enemyId!]);
    game.edit((draft) => {
      const bf = draft.battlefields[0]!;
      bf.units = [];
      bf.gear.push(ampId!, bombId!);
      bf.units.push(enemyId!);
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== ampId && id !== bombId);
      draft.players.p2.base = draft.players.p2.base.filter((id) => id !== enemyId);
    });
    game.play(spell.id);
    settlePlay(game, {
      mode: "1",
      objects: (options) => [options.includes(bombId!) ? bombId! : options[0]!],
    });
    expect(game.state.cards[enemyId!]?.damage).toBe(4);
  });
});

describe("Incorrigible Construct: [Show Off] a Mech; I enter ready if you showed off.", () => {
  it("enters ready when a Mech is shown off, and exhausted otherwise", () => {
    const construct = free("Incorrigible Construct");
    const mech = { ...dummy("shown-mech", 2), tags: ["Mech"] };
    const defs = defsOf(construct, mech);
    const shown = makeGame553({ p1: { hand: [construct.id], base: [mech.id] } }, defs);
    const [mechId] = namedIn(shown, "p1", "base", mech.id);
    shown.play(construct.id);
    settlePlay(shown, { objects: () => [mechId!] });
    const [readyId] = namedIn(shown, "p1", "base", construct.id);
    expect(shown.state.cards[readyId!]!.exhausted).toBe(false);

    const declined = makeGame553({ p1: { hand: [construct.id] } }, defs);
    declined.play(construct.id);
    settlePlay(declined, { yes: false });
    const [exhaustedId] = namedIn(declined, "p1", "base", construct.id);
    expect(declined.state.cards[exhaustedId!]!.exhausted).toBe(true);
  });
});

/** Passes Focus and Priority until no Showdown or Chain is left. */
function closeShowdown(game: ReturnType<typeof makeGame553>) {
  for (let guard = 0; guard < 20; guard++) {
    if (game.state.chain.items.length > 0) game.passBoth();
    else if (game.state.showdown?.focus) {
      game.apply({ type: "passFocus", seat: game.state.showdown.focus });
    } else break;
  }
}

describe("Akali - Brash: first move adds [1][A]; second move banishes top card and lets you play it.", () => {
  it("triggers on the first and second move of the turn", () => {
    const akali = free("Akali - Brash");
    const spell = free("Brawl");
    const defs = defsOf(akali, spell);
    const game = makeGame553(
      {
        p1: { base: [akali.id], mainDeck: [spell.id, spell.id] },
      },
      defs,
    );
    const [akaliId] = namedIn(game, "p1", "base", akali.id);
    const [bf0] = game.state.battlefields.map((bf) => bf.card);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [akaliId!],
      destination: { kind: "battlefield", id: bf0! },
    });
    closeShowdown(game);
    expect(game.state.runePools.p1.energy).toBe(1);
    expect(game.state.runePools.p1.universal).toBe(1);
    // Move back to base (a move, not a standard move) to trigger the second move.
    game.edit((draft) => {
      draft.cards[akaliId!]!.exhausted = false;
    });
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [akaliId!],
      destination: { kind: "base", seat: "p1" },
    });
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [game.state.players.p1.banishment[0]!];
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "banishment", spell.id)).toHaveLength(1);
    expect(game.state.delayed.length).toBeGreaterThan(0);
  });
});
