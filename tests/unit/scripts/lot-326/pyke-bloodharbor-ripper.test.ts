import { describe, expect, it } from "vitest";
import { tokenDefinitionId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  rejectionOf,
  resolveAll,
} from "./helpers";

const pyke = free("Pyke - Bloodharbor Ripper");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(pyke, sergeant, poro);
const goldId = tokenDefinitionId("Gold");

function staged() {
  const game = makeGame(
    {
      p1: { legend: pyke.id, base: [sergeant.id, poro.id] },
      p2: { base: [sergeant.id] },
    },
    defs,
  );
  const [unit] = namedIn(game, "p1", "base", sergeant.id);
  placeAt(game, 0, "p1", [unit!]);
  const [enemy] = namedIn(game, "p2", "base", sergeant.id);
  placeAt(game, 0, "p2", [enemy!]);
  const legend = namedIn(game, "p1", "legendZone", pyke.id)[0]!;
  const activate = () =>
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: legend,
      abilityId: "returnUnitPlayGold",
    });
  return { game, unit: unit!, legend, activate };
}

describe("Pyke - Bloodharbor Ripper: 1 Energy, exhaust: return a friendly battlefield unit and play an exhausted Gold.", () => {
  it("is registered with the activated ability", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Pyke - Bloodharbor Ripper")).toBe(true);
    expect(CARD_SCRIPTS["Pyke - Bloodharbor Ripper"]!.abilities[0]).toMatchObject({
      kind: "activated",
      cost: { energy: 1, exhaustSelf: true },
    });
  });

  it("returns the friendly unit at a battlefield to hand and plays an exhausted Gold token", () => {
    const { game, unit, legend, activate } = staged();
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
    });
    activate();
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", sergeant.id)).toHaveLength(1);
    expect(game.state.players.p1.base).not.toContain(unit);
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
    const gold = namedIn(game, "p1", "base", goldId);
    expect(gold).toHaveLength(1);
    expect(game.state.cards[gold[0]!]).toMatchObject({ token: true, exhausted: true });
    expect(game.state.cards[legend]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("offers no unit in the Base and rejects without a battlefield unit, Energy or a ready legend", () => {
    const withUnit = makeGame(
      { p1: { legend: pyke.id, base: [sergeant.id, sergeant.id, poro.id] } },
      defs,
    );
    const [first, second] = namedIn(withUnit, "p1", "base", sergeant.id);
    placeAt(withUnit, 0, "p1", [first!, second!]);
    const [basePoro] = namedIn(withUnit, "p1", "base", poro.id);
    const legend = namedIn(withUnit, "p1", "legendZone", pyke.id)[0]!;
    withUnit.edit((draft) => {
      draft.runePools.p1.energy = 1;
    });
    withUnit.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: legend,
      abilityId: "returnUnitPlayGold",
    });
    expect([...optionsOf(withUnit)].sort()).toEqual([first!, second!].sort());
    expect(optionsOf(withUnit)).not.toContain(basePoro);

    const noFieldUnit = makeGame({ p1: { legend: pyke.id, base: [poro.id] } }, defs);
    const noFieldLegend = namedIn(noFieldUnit, "p1", "legendZone", pyke.id)[0]!;
    noFieldUnit.edit((draft) => {
      draft.runePools.p1.energy = 1;
    });
    expect(
      rejectionOf(() =>
        noFieldUnit.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: noFieldLegend,
          abilityId: "returnUnitPlayGold",
        }),
      ).code,
    ).toBe("no_legal_targets");

    const poor = staged();
    expect(rejectionOf(poor.activate).code).toBe("cannot_pay_cost");

    const trapped = staged();
    trapped.game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.cards[trapped.legend]!.exhausted = true;
    });
    expect(rejectionOf(trapped.activate).code).toBe("card_exhausted");
  });
});
