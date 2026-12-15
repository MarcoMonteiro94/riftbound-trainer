import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const jax = free("Jax - Grandmaster At Arms");
const armor = free("Cloth Armor");
const blade = free("Doran's Blade");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(jax, armor, blade, sergeant, poro);

function setup() {
  const game = makeGame(
    {
      p1: {
        legend: jax.id,
        base: [armor.id, blade.id, sergeant.id, poro.id],
      },
    },
    defs,
  );
  const [jaxId] = namedIn(game, "p1", "legendZone", jax.id);
  const [armorId] = namedIn(game, "p1", "base", armor.id);
  const [bladeId] = namedIn(game, "p1", "base", blade.id);
  const [unitA] = namedIn(game, "p1", "base", sergeant.id);
  const [unitB] = namedIn(game, "p1", "base", poro.id);
  game.edit((draft) => {
    draft.cards[bladeId!]!.attachedTo = unitA!;
    draft.cards[unitA!]!.attachments = [bladeId!];
    draft.runePools.p1.energy = 1;
  });
  return {
    game,
    jaxId: jaxId!,
    detached: armorId!,
    attached: bladeId!,
    unitA: unitA!,
    unitB: unitB!,
  };
}

describe("Jax - Grandmaster At Arms", () => {
  it("is registered with both activated abilities", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Jax - Grandmaster At Arms")).toBe(true);
    expect(CARD_SCRIPTS["Jax - Grandmaster At Arms"]!.abilities).toHaveLength(2);
  });

  it("attaches a detached Equipment for [1] and [E], moving it to the chosen unit", () => {
    const { game, jaxId, detached, attached, unitB } = setup();
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: jaxId,
      abilityId: "attachDetachedEquipment",
    });
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    game.decide([unitB]);
    resolveAll(game);
    expect(game.state.cards[detached]!.attachedTo).toBe(unitB);
    expect(game.state.cards[unitB]!.attachments).toEqual([detached]);
    expect(game.state.cards[attached]!.attachedTo).not.toBe(detached);
    expect(game.state.cards[jaxId]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("reattaches an attached Equipment for [E] to another chosen friendly unit", () => {
    const { game, jaxId, attached, unitA, unitB } = setup();
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: jaxId,
      abilityId: "attachAttachedEquipment",
    });
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    game.decide([unitB]);
    resolveAll(game);
    expect(game.state.cards[attached]!.attachedTo).toBe(unitB);
    expect(game.state.cards[unitB]!.attachments).toEqual([attached]);
    expect(game.state.cards[unitA]!.attachments).toBeUndefined();
    expect(game.state.cards[jaxId]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(1);
  });

  it("rejects the detached ability with no detached Equipment and the attached one with none attached", () => {
    const { game, jaxId, attached, detached, unitA } = setup();
    game.edit((draft) => {
      draft.cards[attached]!.attachedTo = unitA;
      draft.cards[unitA]!.attachments = [attached];
      draft.cards[detached]!.attachedTo = unitA;
      draft.cards[unitA]!.attachments = [attached, detached];
    });
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: jaxId,
          abilityId: "attachDetachedEquipment",
        }),
      ).code,
    ).toBe("no_legal_targets");

    const noneAttached = makeGame({ p1: { legend: jax.id, base: [armor.id, sergeant.id] } }, defs);
    const [jax2] = namedIn(noneAttached, "p1", "legendZone", jax.id);
    expect(
      rejectionOf(() =>
        noneAttached.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: jax2!,
          abilityId: "attachAttachedEquipment",
        }),
      ).code,
    ).toBe("no_legal_targets");
  });
});
