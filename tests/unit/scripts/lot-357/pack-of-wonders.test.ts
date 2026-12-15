import { describe, expect, it } from "vitest";
import { hashState, moveCard } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  rejectionOf,
  resolveAll,
  type Game,
} from "../lot-315/helpers";

const pack = free("Pack of Wonders");
const seal = def("Seal of Focus");
const poro = free("Daring Poro");
const teemo = free("Teemo - Scout");
const defs = defsOf(pack, seal, poro, teemo);

function staged() {
  const game = makeGame(
    {
      p1: { base: [pack.id, seal.id, poro.id], hand: [teemo.id] },
      p2: { base: [seal.id, poro.id] },
    },
    defs,
  );
  const [packId] = namedIn(game, "p1", "base", pack.id);
  const [friendlyGear] = namedIn(game, "p1", "base", seal.id);
  const [friendlyUnit] = namedIn(game, "p1", "base", poro.id);
  const [hidden] = namedIn(game, "p1", "hand", teemo.id);
  const [enemyGear] = namedIn(game, "p2", "base", seal.id);
  game.edit((draft) => {
    draft.battlefields[0]!.controller = "p1";
    moveCard(draft, hidden!, { zone: "facedown", battlefield: 0 }, { controller: "p1" });
  });
  const facedown = game.state.battlefields[0]!.facedown!;
  return {
    game,
    packId: packId!,
    friendlyGear: friendlyGear!,
    friendlyUnit: friendlyUnit!,
    facedown,
    enemyGear: enemyGear!,
  };
}

const activate = (game: Game, sourceId: string) =>
  game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId,
    abilityId: "returnFriendly",
  });

describe("Pack of Wonders: exhaust: Return another friendly gear, unit, or [Hidden] card to its owner's hand.", () => {
  it("is registered with the activated exhaustSelf ability", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Pack of Wonders")).toBe(true);
    expect(CARD_SCRIPTS["Pack of Wonders"]!.abilities[0]).toMatchObject({
      kind: "activated",
      cost: { exhaustSelf: true },
    });
  });

  it("offers friendly gears, friendly units and a friendly facedown Hidden card, not itself nor enemies", () => {
    const { game, packId, friendlyGear, friendlyUnit, facedown, enemyGear } = staged();
    activate(game, packId);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([friendlyGear, friendlyUnit, facedown].sort());
    expect(optionsOf(game)).not.toContain(packId);
    expect(optionsOf(game)).not.toContain(enemyGear);
  });

  it("returns a facedown Hidden card to its owner's hand", () => {
    const { game, packId, facedown } = staged();
    activate(game, packId);
    game.decide([facedown]);
    resolveAll(game);
    expect(game.state.battlefields[0]!.facedown).toBeNull();
    expect(namedIn(game, "p1", "hand", teemo.id)).toHaveLength(1);
    expect(game.state.cards[packId]!.exhausted).toBe(true);
  });

  it("returns another friendly gear to its owner's hand", () => {
    const { game, packId, friendlyGear } = staged();
    activate(game, packId);
    game.decide([friendlyGear]);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", seal.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", seal.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "base", pack.id)).toHaveLength(1);
  });

  it("rejects the ability when only invalid targets exist", () => {
    const game = makeGame({ p1: { base: [pack.id] }, p2: { base: [seal.id] } }, defs);
    const [packId] = namedIn(game, "p1", "base", pack.id);
    expect(rejectionOf(() => activate(game, packId!)).code).toBe("no_legal_targets");
  });

  it("rejects the ability when Pack of Wonders is exhausted", () => {
    const { game, packId } = staged();
    game.edit((draft) => {
      draft.cards[packId]!.exhausted = true;
    });
    expect(rejectionOf(() => activate(game, packId)).code).toBe("card_exhausted");
  });

  it("replays deterministically", () => {
    const run = () => {
      const { game, packId, facedown } = staged();
      activate(game, packId);
      game.decide([facedown]);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
