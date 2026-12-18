import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  setPool,
  type Game,
} from "./helpers";

const strike = free("Strike Down");
const machete = free("Hunter's Machete");
const sergeant = free("Vanguard Sergeant");
const dummy: CardDefinition = {
  id: "stonewall-dummy",
  name: "Stonewall Dummy",
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 10,
  tags: [],
};
const defs = defsOf(strike, machete, sergeant, dummy);

function equip(game: Game, gear: string, unit: string) {
  setPool(game, 0, { body: 1 });
  game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: gear as never,
    abilityId: "kw:equip:0",
  });
  if (game.state.pendingDecision !== null) game.decide([unit as never]);
  resolveAll(game);
}

function staged() {
  const game = makeGame(
    {
      p1: { hand: [strike.id], base: [sergeant.id, machete.id] },
      p2: { base: [dummy.id] },
    },
    defs,
  );
  const [unit] = namedIn(game, "p1", "base", sergeant.id);
  const [gear] = namedIn(game, "p1", "base", machete.id);
  const [enemy] = namedIn(game, "p2", "base", dummy.id);
  equip(game, gear!, unit!);
  return { game, unit: unit!, gear: gear!, enemy: enemy! };
}

describe("Strike Down: Choose an equipped friendly unit. It deals damage equal to its Might to an enemy unit. Then detach an Equipment from it.", () => {
  it("is registered with an equipped friendly unit, an enemy unit, damage by Might and a detach", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Strike Down")).toBe(true);
    expect(CARD_SCRIPTS["Strike Down"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit", controller: "friendly", equipped: true } },
        { kind: "choose", filter: { type: "unit", controller: "enemy" } },
        { kind: "deal", amount: { mightOf: { bound: "unit" } } },
        { kind: "choose", when: "resolution", bind: "equipment" },
        { kind: "detach", card: { bound: "equipment" } },
      ],
    });
  });

  it("deals the equipped unit's Might to an enemy unit and detaches the Equipment", () => {
    const { game, unit, gear, enemy } = staged();
    expect(game.state.cards[gear]!.attachedTo).toBe(unit);
    game.play(strike.id);
    resolveAll(game);
    // Hunter's Machete has a printed +2 Might (#777).
    expect(game.state.cards[enemy]!.damage).toBe(4 + 2);
    expect(game.state.cards[gear]!.attachedTo).toBeUndefined();
    expect(game.state.cards[unit]!.attachments).toBeUndefined();
    expect(namedIn(game, "p1", "base", machete.id)).toHaveLength(1);
  });

  it("chooses which Equipment to detach when more than one is attached", () => {
    const game = makeGame(
      {
        p1: { hand: [strike.id], base: [sergeant.id, machete.id, machete.id] },
        p2: { base: [dummy.id] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    const [gearA, gearB] = namedIn(game, "p1", "base", machete.id);
    equip(game, gearA!, unit!);
    equip(game, gearB!, unit!);
    expect(game.state.cards[unit!]!.attachments).toEqual([gearA!, gearB!]);
    game.play(strike.id);
    driveWith(game, (decision) => {
      if (decision.kind !== "chooseObjects") throw new Error(`Unexpected ${decision.kind}`);
      return [gearB!];
    });
    resolveAll(game);
    expect(game.state.cards[gearA!]!.attachedTo).toBe(unit!);
    expect(game.state.cards[gearB!]!.attachedTo).toBeUndefined();
    expect(game.state.cards[unit!]!.attachments).toEqual([gearA!]);
  });

  it("rejects when the friendly unit is not equipped or there is no enemy unit", () => {
    const unequipped = makeGame(
      {
        p1: { hand: [strike.id], base: [sergeant.id, machete.id] },
        p2: { base: [dummy.id] },
      },
      defs,
    );
    expect(rejectionOf(() => unequipped.play(strike.id)).code).toBe("no_legal_targets");

    const { game } = staged();
    game.edit((draft) => {
      draft.players.p2.base = draft.players.p2.base.filter(
        (id) => draft.cards[id]!.defId !== dummy.id,
      );
    });
    expect(rejectionOf(() => game.play(strike.id)).code).toBe("no_legal_targets");
  });
});
