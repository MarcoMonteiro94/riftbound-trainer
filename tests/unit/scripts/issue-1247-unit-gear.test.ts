import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  addEffect,
  attachedAbilities,
  getMight,
  isUnitGear,
  isUnitLike,
  keywordsOf,
  type CardDefinition,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { buildTableView } from "@/lib/sim/client";
import {
  conquerWith,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  type Game,
} from "./lot-331/helpers";
import { drive } from "./lot-328/helpers";

const providers = DEFAULT_RULES.effectProviders;

function setPool(game: Game, energy: number, power: Record<string, number> = {}) {
  game.edit((draft) => {
    draft.runePools.p1.energy = energy;
    draft.runePools.p1.power = power as typeof draft.runePools.p1.power;
  });
}

function equip(game: Game, gear: CardInstanceId, target: CardInstanceId, power: string[]) {
  setPool(game, 20, Object.fromEntries(power.map((domain) => [domain, 20])));
  game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: gear,
    abilityId: "kw:equip:0",
  });
  drive(game, {
    pick: (options) => (options.includes(target) ? [target] : [options[0]!]),
    yesNo: true,
  });
}

function poweredGear(id: string, energyCost: number): CardDefinition {
  return {
    id,
    name: id,
    type: "gear",
    domains: ["order"],
    energyCost,
    powerCost: [],
    tags: [],
  };
}

describe("#1247: Mirror Image copies a unit gear (Patched Porobot)", () => {
  it("turns the Reflection token into a 2-Might copy with Temporary", () => {
    const mirror = free("Mirror Image");
    const porobot = free("Patched Porobot");
    const game = makeGame(
      { p1: { hand: [mirror.id], base: [porobot.id] } },
      defsOf(mirror, porobot),
    );
    const [model] = namedIn(game, "p1", "base", porobot.id);
    game.play(mirror.id);
    resolveAll(game);
    const copy = game.state.players.p1.base.find((id) => id !== model)!;
    expect(game.state.cards[copy]).toMatchObject({
      defId: porobot.id,
      token: true,
      owner: "p1",
      controller: "p1",
      exhausted: false,
    });
    expect(getMight(game.state, game.defs, copy, providers)).toBe(2);
    expect(keywordsOf(game.state, game.defs, copy, providers)).toContainEqual({ id: "temporary" });
    expect(isUnitGear(game.state, copy)).toBe(true);
    const view = buildTableView(game.state, game.defs, "p1");
    const shown = view.you.base.find((card) => card.id === copy)!;
    expect(shown.label).toContain("Patched Porobot");
    expect(shown.label).toContain("2 Might");
  });

  it("copies a gear made a unit gear by Orianna / Upgrade!!! (unitGear effect)", () => {
    const mirror = free("Mirror Image");
    const gear = poweredGear("orianna-unit-gear", 3);
    const game = makeGame({ p1: { hand: [mirror.id], base: [gear.id] } }, defsOf(mirror, gear));
    const [model] = namedIn(game, "p1", "base", gear.id);
    game.edit((draft) => {
      addEffect(
        draft,
        game.defs,
        {
          sourceId: model!,
          target: model!,
          op: { kind: "unitGear", might: 3 },
          duration: "thisTurn",
        },
        providers,
      );
    });
    game.play(mirror.id);
    resolveAll(game);
    const copy = game.state.players.p1.base.find((id) => id !== model)!;
    expect(game.state.cards[copy]!.defId).toBe(gear.id);
    expect(getMight(game.state, game.defs, copy, providers)).toBe(3);
    expect(isUnitLike(game.state, game.defs[gear.id], copy)).toBe(true);
    expect(isUnitGear(game.state, copy)).toBe(true);
  });

  it("keeps copying normal units as before", () => {
    const mirror = free("Mirror Image");
    const model = free("Vanguard Sergeant");
    const game = makeGame({ p1: { hand: [mirror.id], base: [model.id] } }, defsOf(mirror, model));
    const [source] = namedIn(game, "p1", "base", model.id);
    game.play(mirror.id);
    resolveAll(game);
    const copy = game.state.players.p1.base.find((id) => id !== source)!;
    expect(game.state.cards[copy]!.defId).toBe(model.id);
    expect(getMight(game.state, game.defs, copy, providers)).toBe(4);
    expect(isUnitGear(game.state, copy)).toBe(false);
  });
});

describe("#1247: Shady Spectacles copies a unit gear onto the equipped unit", () => {
  it("becomes a copy of Patched Porobot for as long as attached", () => {
    const shade = free("Shady Spectacles");
    const porobot = free("Patched Porobot");
    const host = free("Vanguard Sergeant");
    const game = makeGame(
      { p1: { base: [shade.id, host.id, porobot.id] } },
      defsOf(shade, host, porobot),
    );
    const [gear] = namedIn(game, "p1", "base", shade.id);
    const [hostId] = namedIn(game, "p1", "base", host.id);
    equip(game, gear!, hostId!, ["order"]);
    expect(game.state.cards[hostId!]!.defId).toBe(porobot.id);
    expect(getMight(game.state, game.defs, hostId!, providers)).toBe(2);
    expect(isUnitGear(game.state, hostId!)).toBe(true);
  });
});

describe("#1247: LeBlanc - Deceiver plays a Reflection copy of a unit gear", () => {
  it("copies a Patched Porobot at the event battlefield", () => {
    const deceiver = free("LeBlanc - Deceiver");
    const porobot = free("Patched Porobot");
    const other = free("Vanguard Sergeant");
    const discard = free("Gust");
    const game = makeGame(
      {
        p1: {
          legend: deceiver.id,
          base: [porobot.id],
          hand: [discard.id],
          mainDeck: Array<string>(4).fill(discard.id),
        },
        p2: { mainDeck: Array<string>(4).fill(discard.id) },
      },
      defsOf(deceiver, porobot, other, discard),
    );
    const [model] = namedIn(game, "p1", "base", porobot.id);
    conquerWith(game, [model!], 0);
    drive(game, {
      yesNo: true,
      pick: (options) => [options[0]!],
    });
    const token = game.state.battlefields[0]!.units.find(
      (id) => game.state.cards[id]!.token === true,
    );
    expect(token).toBeDefined();
    expect(game.state.cards[token!]!.defId).toBe(porobot.id);
    expect(getMight(game.state, game.defs, token!, providers)).toBe(2);
    expect(isUnitLike(game.state, game.defs[porobot.id], token!)).toBe(true);
  });
});

describe("#1247: Svellsongur copies the rules text of a unit gear", () => {
  it("copies Patched Porobot's abilities to Svellsongur while attached", () => {
    const svell = free("Svellsongur");
    const porobot = free("Patched Porobot");
    const game = makeGame({ p1: { base: [svell.id, porobot.id] } }, defsOf(svell, porobot));
    const [gear] = namedIn(game, "p1", "base", svell.id);
    const [model] = namedIn(game, "p1", "base", porobot.id);
    equip(game, gear!, model!, ["calm"]);
    const ids = attachedAbilities(game.state, game.defs, model!).map((ability) => ability.id);
    expect(ids).toContain(`kw:effectText:${gear}:onPlayDrawWithThreeOtherGear`);
  });
});

describe("#1248: Might triggers fire for unit gears", () => {
  it("Fiora - Worthy offers to pay Order and readies a unit gear that became Mighty", () => {
    const fiora = free("Fiora - Worthy");
    const porobot = free("Patched Porobot");
    const glory = free("Call to Glory");
    const game = makeGame(
      { p1: { base: [fiora.id, porobot.id], hand: [glory.id] } },
      defsOf(fiora, porobot, glory),
    );
    const [unit] = namedIn(game, "p1", "base", porobot.id);
    game.edit((draft) => {
      draft.cards[unit!]!.exhausted = true;
    });
    setPool(game, 3, { order: 1 });
    game.play(glory.id);
    drive(game, {
      yesNo: true,
      pick: (options) => (options.includes(unit!) ? [unit!] : [options[0]!]),
    });
    expect(getMight(game.state, game.defs, unit!, providers)).toBe(5);
    expect(game.state.cards[unit!]!.exhausted).toBe(false);
    expect(game.state.runePools.p1.power.order ?? 0).toBe(0);
  });

  it("Fiora - Grand Duelist triggers when a unit gear becomes Mighty", () => {
    const fiora = free("Fiora - Grand Duelist");
    const porobot = free("Patched Porobot");
    const glory = free("Call to Glory");
    const rune = free("Fury Rune");
    const game = makeGame(
      {
        p1: {
          legend: fiora.id,
          base: [porobot.id],
          hand: [glory.id],
          runeDeck: [rune.id],
        },
      },
      defsOf(fiora, porobot, glory, rune),
    );
    const [unit] = namedIn(game, "p1", "base", porobot.id);
    const legend = game.state.players.p1.legendZone[0]!;
    setPool(game, 3);
    game.play(glory.id);
    drive(game, {
      yesNo: true,
      pick: (options) => (options.includes(unit!) ? [unit!] : [options[0]!]),
    });
    expect(getMight(game.state, game.defs, unit!, providers)).toBe(5);
    expect(game.state.cards[legend]!.exhausted).toBe(true);
    expect(namedIn(game, "p1", "base", rune.id)).toHaveLength(1);
  });

  it("Ahri - Confident gains +1 Might when an enemy unit gear here loses Might", () => {
    const ahri = free("Ahri - Confident");
    const porobot = free("Patched Porobot");
    const shrink = {
      id: "test-shrink",
      name: "Test Shrink",
      type: "spell" as const,
      domains: ["calm" as const],
      energyCost: 0,
      powerCost: [],
      tags: [],
    };
    const game = makeGame(
      { p1: { hand: [shrink.id], base: [ahri.id] }, p2: { base: [porobot.id] } },
      defsOf(ahri, porobot, shrink),
      [
        {
          name: shrink.name,
          abilities: [],
          effect: {
            kind: "sequence",
            steps: [
              {
                kind: "choose",
                filter: { type: "unit", controller: "enemy" },
                count: { exact: 1 },
                bind: "foe",
              },
              { kind: "giveMight", target: { bound: "foe" }, amount: -1, duration: "thisTurn" },
            ],
          },
        },
      ],
    );
    const [ahriId] = namedIn(game, "p1", "base", ahri.id);
    const [foeId] = namedIn(game, "p2", "base", porobot.id);
    placeAt(game, 0, "p1", [ahriId!]);
    placeAt(game, 0, "p2", [foeId!]);
    const before = getMight(game.state, game.defs, ahriId!, providers);
    game.play(shrink.id);
    drive(game, {
      pick: (options) => (options.includes(foeId!) ? [foeId!] : [options[0]!]),
    });
    expect(getMight(game.state, game.defs, foeId!, providers)).toBe(1);
    expect(getMight(game.state, game.defs, ahriId!, providers)).toBe(before + 1);
  });
});

describe("#1249: Back Off stuns a unit gear even with Gangplank - Naval in the match", () => {
  it("stuns Patched Porobot while an unempowered Gangplank is only present", () => {
    const backOff = free("Back Off");
    const porobot = free("Patched Porobot");
    const gangplank = free("Gangplank - Naval");
    const filler = free("Gust");
    const game = makeGame(
      {
        p1: { base: [gangplank.id], hand: [backOff.id], mainDeck: [filler.id] },
        p2: { base: [porobot.id], mainDeck: [filler.id] },
      },
      defsOf(backOff, porobot, gangplank, filler),
    );
    const [foe] = namedIn(game, "p2", "base", porobot.id);
    game.play(backOff.id);
    drive(game, {
      pick: (options) => (options.includes(foe!) ? [foe!] : [options[0]!]),
    });
    expect(game.state.cards[foe!]!.stunned).toBe(true);
  });

  it("still lets Gangplank - Naval replace a stun that chooses him while Empowered", () => {
    const backOff = free("Back Off");
    const gangplank = free("Gangplank - Naval");
    const game = makeGame(
      { p1: { hand: [backOff.id], base: [gangplank.id] } },
      defsOf(backOff, gangplank),
    );
    const [gp] = namedIn(game, "p1", "base", gangplank.id);
    game.edit((draft) => {
      draft.cards[gp!]!.empowered = true;
    });
    game.play(backOff.id);
    drive(game, {
      pick: (options) => (options.includes(gp!) ? [gp!] : [options[0]!]),
    });
    expect(game.state.cards[gp!]!.stunned).toBeUndefined();
    expect(getMight(game.state, game.defs, gp!, providers)).toBe(6 + 3);
  });
});
