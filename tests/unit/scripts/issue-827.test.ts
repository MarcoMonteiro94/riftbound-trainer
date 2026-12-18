import { describe, expect, it } from "vitest";
import { defsOf, free, makeGame, namedIn, placeAt, setPool } from "./lot-351/helpers";

const azir = free("Azir - Ascendant");
const poro = free("Daring Poro");
const keeper = free("Clockwork Keeper");
const shield = free("Doran's Shield");
const defs = defsOf(azir, poro, keeper, shield);

describe("Azir - Ascendant swaps out of a Combat Showdown (#827)", () => {
  it("reconciles the designation while the effect awaits a decision and the Combat resolves", () => {
    const game = makeGame(
      {
        p1: { base: [azir.id, poro.id, shield.id] },
        p2: { base: [keeper.id] },
      },
      defs,
    );
    const [azirId] = namedIn(game, "p1", "base", azir.id);
    const [poroId] = namedIn(game, "p1", "base", poro.id);
    const [shieldId] = namedIn(game, "p1", "base", shield.id);
    const [defenderId] = namedIn(game, "p2", "base", keeper.id);
    placeAt(game, 0, "p2", [defenderId!]);
    game.edit((draft) => {
      draft.cards[shieldId!]!.attachedTo = poroId;
      draft.cards[poroId!]!.attachments = [shieldId!];
    });

    const battlefield = game.state.battlefields[0]!.card;
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [azirId!],
      destination: { kind: "battlefield", id: battlefield },
    });
    expect(game.state.showdown?.kind).toBe("combat");
    expect(game.state.showdown?.combat?.designations[azirId!]).toBe("attacker");

    setPool(game, 0, { calm: 1 });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: azirId!,
      abilityId: "swapLocationsMaybeAttachEquipment",
    });
    game.decide([poroId!]);
    game.apply({ type: "passPriority", seat: "p1" });
    // Resolving the ability moves Azir out and Poro in, then pauses on the may-attach
    // decision: no ConservationError and the stale designation of Azir is already gone.
    expect(() => game.apply({ type: "passPriority", seat: "p2" })).not.toThrow();
    expect(game.state.pendingDecision?.kind).toBe("yesNo");
    expect(game.state.showdown?.combat?.designations).toEqual({
      [defenderId!]: "defender",
    });
    expect(game.state.players.p1.base).toContain(azirId!);
    expect(game.state.battlefields[0]!.units).toContain(poroId!);
    expect(game.state.battlefields[0]!.units).not.toContain(azirId!);

    game.decide(false);
    for (let guard = 0; guard < 6 && game.state.showdown !== null; guard += 1) {
      const focus = game.state.showdown.focus;
      if (focus === null) {
        throw new Error(
          `Combat stuck without Focus (${game.state.pendingDecision?.kind ?? "no decision"})`,
        );
      }
      game.apply({ type: "passFocus", seat: focus });
    }
    expect(game.state.showdown).toBeNull();
    expect(game.state.battlefields[0]!.units).not.toContain(azirId!);
  });
});
