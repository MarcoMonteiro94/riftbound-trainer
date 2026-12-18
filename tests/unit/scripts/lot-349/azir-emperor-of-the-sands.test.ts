import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, legalIntents, hasKeyword } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  gearDef,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  setExhausted,
  setPool,
  settle,
  type Game,
} from "./helpers";

const azir = free("Azir - Emperor of the Sands");
const equipment = gearDef("test-equipment", { energyCost: 0 }, true);
const nonEquipment = gearDef("test-gear", { energyCost: 0 }, false);
const defs = defsOf(azir, equipment, nonEquipment);
const providers = DEFAULT_RULES.effectProviders;

function stage(withEquipment = false) {
  const game = makeGame(
    {
      p1: {
        legend: azir.id,
        base: ["token:Sand Soldier"],
        hand: [equipment.id, nonEquipment.id],
      },
      p2: { base: ["token:Sand Soldier"] },
    },
    defs,
  );
  const [azirId] = namedIn(game, "p1", "legendZone", azir.id);
  game.edit((draft) => {
    for (const bf of draft.battlefields) bf.controller = "p1";
  });
  if (withEquipment) {
    game.play(equipment.id);
    resolveAll(game);
  }
  return { game, azirId: azirId! };
}

function activate(game: Game, sourceId: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId,
    abilityId: "playSandSoldierAfterEquipment",
  });
}

/** Resolves the activation; the token's Weaponmaster asks about the Equipment in play (#753): decline. */
function resolveDecliningWeaponmaster(game: Game) {
  settle(game);
  if (game.state.pendingDecision !== null) game.decide([]);
  resolveAll(game);
}

describe("Azir - Emperor of the Sands: Your Sand Soldiers have [Weaponmaster]. [E], [Exhaust]: Play a 2 Might Sand Soldier token. Use only if you've played an Equipment this turn.", () => {
  it("is registered with the Weaponmaster passive and the Equipment-conditional activation", () => {
    expect(CARD_SCRIPTS["Azir - Emperor of the Sands"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly", name: "Sand Soldier" },
          op: { kind: "grantKeyword", keyword: { id: "weaponmaster" } },
        },
      ],
    });
    expect(CARD_SCRIPTS["Azir - Emperor of the Sands"]!.abilities[1]).toMatchObject({
      kind: "activated",
      cost: { energy: 1, exhaustSelf: true },
      condition: {
        kind: "playedThisTurn",
        whose: "you",
        tag: "Equipment",
        compare: { op: "gte", value: 1 },
      },
    });
  });

  it("gives friendly Sand Soldiers Weaponmaster, not the opponent's", () => {
    const { game } = stage();
    const [mine] = namedIn(game, "p1", "base", "token:Sand Soldier");
    const [theirs] = namedIn(game, "p2", "base", "token:Sand Soldier");
    expect(hasKeyword(game.state, game.defs, mine!, "weaponmaster", providers)).toBe(true);
    expect(hasKeyword(game.state, game.defs, theirs!, "weaponmaster", providers)).toBe(false);
  });

  it("cannot be activated before an Equipment is played or after a non-Equipment", () => {
    const { game, azirId } = stage();
    setPool(game, 1);
    expect(rejectionOf(() => activate(game, azirId)).code).toBe("condition_not_met");

    game.play(nonEquipment.id);
    resolveAll(game);
    expect(rejectionOf(() => activate(game, azirId)).code).toBe("condition_not_met");
    expect(namedIn(game, "p1", "base", "token:Sand Soldier")).toHaveLength(1);
  });

  it("plays a 2 Might Sand Soldier token to the base after an Equipment is played", () => {
    const { game, azirId } = stage(true);
    setPool(game, 1);
    const before = namedIn(game, "p1", "base", "token:Sand Soldier");
    const offers = legalIntents(game.state, "p1", game.defs).filter(
      (intent) =>
        intent.type === "activateAbility" &&
        intent.sourceId === azirId &&
        intent.abilityId === "playSandSoldierAfterEquipment",
    );
    expect(offers).toHaveLength(1);
    activate(game, azirId);
    resolveDecliningWeaponmaster(game);
    const soldiers = namedIn(game, "p1", "base", "token:Sand Soldier");
    expect(soldiers).toHaveLength(before.length + 1);
    const created = soldiers.filter((id) => !before.includes(id));
    expect(created).toHaveLength(1);
    expect(game.state.cards[created[0]!]).toMatchObject({
      token: true,
      defId: "token:Sand Soldier",
    });
    expect(game.state.cards[azirId]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("cannot be activated while Azir is exhausted, but can after being readied again", () => {
    const { game, azirId } = stage(true);
    setPool(game, 2);
    activate(game, azirId);
    resolveDecliningWeaponmaster(game);
    expect(rejectionOf(() => activate(game, azirId)).code).toBe("card_exhausted");
    setExhausted(game, azirId, false);
    activate(game, azirId);
    resolveDecliningWeaponmaster(game);
    expect(namedIn(game, "p1", "base", "token:Sand Soldier")).toHaveLength(3);
  });
});
