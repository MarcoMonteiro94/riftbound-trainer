import { describe, expect, it } from "vitest";
import { legalIntents } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  driveWith,
  field,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  setPool,
  type Game,
} from "./helpers";

const azir = free("Azir - Ascendant");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const sword = free("Long Sword");
const defs = defsOf(azir, poro, sergeant, sword);

function activate(game: Game, sourceId: string, targetId: string, attach: boolean | null) {
  game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: sourceId as never,
    abilityId: "swapLocationsMaybeAttachEquipment",
  });
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") {
      const options = decision.options as readonly string[];
      return options.includes(targetId) ? [targetId] : [options[0]!];
    }
    if (decision.kind === "yesNo") {
      if (attach === null) throw new Error("Unexpected may decision");
      return attach;
    }
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("Azir - Ascendant: [Action] pay [calm]: swap locations with a friendly unit, maybe attach its Equipment.", () => {
  it("is registered with the once-per-turn Action cost", () => {
    expect(CARD_SCRIPTS["Azir - Ascendant"]!.abilities[0]).toMatchObject({
      id: "swapLocationsMaybeAttachEquipment",
      kind: "activated",
      keywords: [{ id: "action" }],
      limit: { per: "turn", times: 1 },
      cost: { power: ["calm"] },
    });
  });

  it("swaps Azir and the chosen unit's locations for [calm]", () => {
    const game = makeGame({ p1: { base: [azir.id, poro.id] } }, defs);
    const [azirId] = namedIn(game, "p1", "base", azir.id);
    const [poroId] = namedIn(game, "p1", "base", poro.id);
    placeAt(game, 0, "p1", [poroId!]);
    setPool(game, 0, { calm: 1 });
    activate(game, azirId!, poroId!, null);
    expect(field(game, 0).units).toContain(azirId);
    expect(field(game, 0).units).not.toContain(poroId);
    expect(game.state.players.p1.base).toContain(poroId);
    expect(game.state.players.p1.base).not.toContain(azirId);
    expect(game.state.runePools.p1.power.calm ?? 0).toBe(0);
  });

  it("may attach one of the chosen unit's Equipment to Azir", () => {
    const game = makeGame({ p1: { base: [azir.id, poro.id, sword.id] } }, defs);
    const [azirId] = namedIn(game, "p1", "base", azir.id);
    const [poroId] = namedIn(game, "p1", "base", poro.id);
    const [swordId] = namedIn(game, "p1", "base", sword.id);
    placeAt(game, 0, "p1", [poroId!]);
    game.edit((draft) => {
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== swordId);
      draft.battlefields[0]!.gear.push(swordId!);
      draft.cards[swordId!]!.attachedTo = poroId;
      draft.cards[poroId!]!.attachments = [swordId!];
    });
    setPool(game, 0, { calm: 1 });
    activate(game, azirId!, poroId!, true);
    expect(game.state.cards[swordId!]!.attachedTo).toBe(azirId);
    expect(game.state.cards[azirId!]!.attachments).toEqual([swordId]);
  });

  it("can decline the may attach", () => {
    const game = makeGame({ p1: { base: [azir.id, poro.id, sword.id] } }, defs);
    const [azirId] = namedIn(game, "p1", "base", azir.id);
    const [poroId] = namedIn(game, "p1", "base", poro.id);
    const [swordId] = namedIn(game, "p1", "base", sword.id);
    placeAt(game, 0, "p1", [poroId!]);
    game.edit((draft) => {
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== swordId);
      draft.battlefields[0]!.gear.push(swordId!);
      draft.cards[swordId!]!.attachedTo = poroId;
      draft.cards[poroId!]!.attachments = [swordId!];
    });
    setPool(game, 0, { calm: 1 });
    activate(game, azirId!, poroId!, false);
    expect(game.state.cards[swordId!]!.attachedTo).toBe(poroId);
    expect(game.state.cards[azirId!]!.attachments ?? []).toEqual([]);
  });

  it("rejects without [calm], without a friendly unit, and after its once-per-turn use", () => {
    const noPower = makeGame({ p1: { base: [azir.id, poro.id] } }, defs);
    const [azirNoPower] = namedIn(noPower, "p1", "base", azir.id);
    expect(
      rejectionOf(() =>
        noPower.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: azirNoPower!,
          abilityId: "swapLocationsMaybeAttachEquipment",
        }),
      ).code,
    ).toBe("cannot_pay_cost");

    const used = makeGame({ p1: { base: [azir.id, poro.id] } }, defs);
    const [azirUsed] = namedIn(used, "p1", "base", azir.id);
    const [poroUsed] = namedIn(used, "p1", "base", poro.id);
    placeAt(used, 0, "p1", [poroUsed!]);
    setPool(used, 0, { calm: 1 });
    activate(used, azirUsed!, poroUsed!, null);
    setPool(used, 0, { calm: 1 });
    expect(
      rejectionOf(() =>
        used.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: azirUsed!,
          abilityId: "swapLocationsMaybeAttachEquipment",
        }),
      ).code,
    ).toBe("ability_limit_reached");
    expect(
      legalIntents(used.state, "p1", used.defs).some(
        (intent) =>
          intent.type === "activateAbility" &&
          intent.sourceId === azirUsed &&
          intent.abilityId === "swapLocationsMaybeAttachEquipment",
      ),
    ).toBe(false);
  });
});
