import { describe, expect, it } from "vitest";
import type { CardDefinition, CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  def,
  defsOf,
  field,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const riven = def("Riven - Shattered");
const equipment: CardDefinition = {
  id: "test-equipment",
  name: "Test Equipment",
  type: "gear",
  domains: ["calm"],
  energyCost: 1,
  powerCost: [],
  tags: ["Equipment"],
};
const plainGear: CardDefinition = {
  id: "plain-gear",
  name: "Plain Gear",
  type: "gear",
  domains: ["calm"],
  energyCost: 1,
  powerCost: [],
  tags: [],
};
const enemy: CardDefinition = {
  id: "target-dummy",
  name: "Target Dummy",
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might: 10,
  tags: [],
};
const annie = def("Annie - Fiery");
const poro = free("Daring Poro");
const defs = defsOf(riven, equipment, plainGear, enemy, annie, poro);

function stage(equipmentCount: number, extras: { bonus?: boolean; away?: boolean } = {}) {
  const game = makeGame(
    {
      p1: {
        base: [
          riven.id,
          ...Array<string>(equipmentCount).fill(equipment.id),
          plainGear.id,
          ...(extras.bonus ? [annie.id] : []),
        ],
      },
      p2: {
        base: [enemy.id, enemy.id, ...(extras.away ? [enemy.id] : [])],
        mainDeck: Array<string>(4).fill(poro.id),
      },
    },
    defs,
  );
  const [rivenId] = namedIn(game, "p1", "base", riven.id) as [CardInstanceId];
  const gears = namedIn(game, "p1", "base", equipment.id);
  game.edit((draft) => {
    for (const gear of gears.slice(0, equipmentCount)) {
      draft.cards[gear]!.attachedTo = rivenId;
      (draft.cards[rivenId]!.attachments ??= []).push(gear);
    }
  });
  const [enemyA, enemyB, enemyAway] = namedIn(game, "p2", "base", enemy.id);
  placeAt(game, 0, "p2", [enemyA!, enemyB!]);
  if (extras.away) placeAt(game, 1, "p2", [enemyAway!]);
  attack(game, [rivenId!]);
  settle(game);
  if (game.state.pendingDecision !== null) {
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    const options = game.state.pendingDecision.options as readonly CardInstanceId[];
    expect(options).toEqual(expect.arrayContaining([enemyA, enemyB]));
    if (extras.away) expect(options).not.toContain(enemyAway);
    game.decide([enemyA]);
  }
  resolveAll(game);
  return { game, enemyA: enemyA!, enemyB: enemyB!, enemyAway, rivenId: rivenId! };
}

const damageOf = (game: Game, id: CardInstanceId) => game.state.cards[id]!.damage;

describe("Riven - Shattered: [Weaponmaster]. When I attack, choose an enemy unit here. Deal 2 to it for each Equipment attached to me.", () => {
  it("is registered with Weaponmaster and the attack trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Riven - Shattered")).toBe(true);
    expect(CARD_SCRIPTS["Riven - Shattered"]!.keywords).toEqual([{ id: "weaponmaster" }]);
    expect(CARD_SCRIPTS["Riven - Shattered"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { controller: "enemy", location: "here" } },
          {
            kind: "deal",
            amount: {
              multiply: {
                factor: 2,
                amount: { countOf: { type: "gear", tags: ["Equipment"], attachedTo: "self" } },
              },
            },
          },
        ],
      },
    });
  });

  it("deals 2 per Equipment attached to Riven and ignores other gear", () => {
    const { game, enemyA, enemyB, rivenId } = stage(2);
    expect(damageOf(game, enemyA)).toBe(4);
    expect(damageOf(game, enemyB)).toBe(0);
    expect(game.state.cards[rivenId]!.attachments).toHaveLength(2);
    expect(field(game, 0).units).toContain(rivenId);
  });

  it("deals nothing with no Equipment attached to Riven", () => {
    const { game, enemyA } = stage(0);
    expect(damageOf(game, enemyA)).toBe(0);
  });

  it("offers only enemy units at the attacked battlefield", () => {
    const { game, enemyAway } = stage(1, { away: true });
    expect(damageOf(game, enemyAway!)).toBe(0);
    expect(field(game, 1).units).toContain(enemyAway);
  });

  it("adds Bonus Damage once to the single Deal", () => {
    const { game, enemyA } = stage(2, { bonus: true });
    // 2 × 2 Equipment = 4, plus 1 Bonus Damage once (not once per Equipment).
    expect(damageOf(game, enemyA)).toBe(5);
  });
});
