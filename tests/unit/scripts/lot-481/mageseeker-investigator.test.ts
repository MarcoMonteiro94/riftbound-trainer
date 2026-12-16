import { describe, expect, it } from "vitest";
import { legalIntents, type CardInstanceId, type IntentInput } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  field,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  type Game,
} from "./helpers";

const mageseeker = def("Mageseeker Investigator");
const unitDef = free("Vanguard Sergeant");
const defs = defsOf(mageseeker, unitDef);

type Move = {
  type: "standardMove";
  seat: "p1" | "p2";
  unitIds: CardInstanceId[];
  destination: { kind: "battlefield"; id: CardInstanceId } | { kind: "base"; seat: "p1" | "p2" };
  payWith?: readonly { runeId: string; ability: "exhaust" | "recycle" }[];
};

function stage(options: { owner: "p1" | "p2"; atField: 0 | 1 }): {
  game: Game;
  units: CardInstanceId[];
  destination: CardInstanceId;
} {
  const game = makeGame(
    {
      p1: { base: [unitDef.id, unitDef.id, unitDef.id] },
      p2: { base: [mageseeker.id] },
    },
    defs,
  );
  const [mageseekerId] = namedIn(game, "p2", "base", mageseeker.id);
  if (options.owner === "p2") {
    placeAt(game, options.atField, "p2", [mageseekerId!]);
  } else {
    game.edit((draft) => {
      draft.players.p2.base = draft.players.p2.base.filter((id) => id !== mageseekerId);
      draft.cards[mageseekerId!]!.controller = "p1";
      draft.battlefields[options.atField]!.units.push(mageseekerId!);
      draft.battlefields[options.atField]!.controller = "p1";
      draft.cards[draft.battlefields[options.atField]!.card]!.controller = "p1";
    });
  }
  const units = namedIn(game, "p1", "base", unitDef.id);
  return { game, units, destination: field(game, 0).card };
}

describe("Mageseeker Investigator: opponents pay [rainbow] for each unit beyond the first moving multiple units to my battlefield.", () => {
  it("is registered with the Standard Move cost for opponents here", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Mageseeker Investigator")).toBe(true);
    expect(CARD_SCRIPTS["Mageseeker Investigator"]!.abilities).toMatchObject([
      {
        kind: "passive",
        effects: [
          {
            affects: { player: "opponent" },
            op: { kind: "standardMoveCost", perAdditionalUnit: { power: ["A"] }, at: "here" },
          },
        ],
      },
    ]);
  });

  it("charges [rainbow] for each unit beyond the first moved together to its battlefield", () => {
    const { game, units, destination } = stage({ owner: "p2", atField: 0 });
    expect(() =>
      game.apply({
        type: "standardMove",
        seat: "p1",
        unitIds: [units[0]!, units[1]!],
        destination: { kind: "battlefield", id: destination },
      } satisfies Move),
    ).toThrow(/Power/);
    game.edit((draft) => {
      draft.runePools.p1.universal = 1;
    });
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [units[0]!, units[1]!],
      destination: { kind: "battlefield", id: destination },
    } satisfies Move);
    expect(game.state.runePools.p1.universal).toBe(0);
    expect(field(game, 0).units).toEqual(expect.arrayContaining([units[0], units[1]]));
  });

  it("charges nothing for a single unit", () => {
    const { game, units, destination } = stage({ owner: "p2", atField: 0 });
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [units[0]!],
      destination: { kind: "battlefield", id: destination },
    } satisfies Move);
    expect(field(game, 0).units).toContain(units[0]);
  });

  it("charges for two extra units when three move together", () => {
    const { game, units, destination } = stage({ owner: "p2", atField: 0 });
    game.edit((draft) => {
      draft.runePools.p1.universal = 1;
    });
    expect(
      rejectionOf(() =>
        game.apply({
          type: "standardMove",
          seat: "p1",
          unitIds: [units[0]!, units[1]!, units[2]!],
          destination: { kind: "battlefield", id: destination },
        } satisfies Move),
      ).code,
    ).toBe("cannot_pay_cost");
    game.edit((draft) => {
      draft.runePools.p1.universal = 2;
    });
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [units[0]!, units[1]!, units[2]!],
      destination: { kind: "battlefield", id: destination },
    } satisfies Move);
    expect(game.state.runePools.p1.universal).toBe(0);
  });

  it("does not charge at another battlefield", () => {
    const { game, units, destination } = stage({ owner: "p2", atField: 1 });
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [units[0]!, units[1]!],
      destination: { kind: "battlefield", id: destination },
    } satisfies Move);
    expect(field(game, 0).units).toEqual(expect.arrayContaining([units[0], units[1]]));
  });

  it("does not charge its controller moving units to its own battlefield", () => {
    const { game, units, destination } = stage({ owner: "p1", atField: 0 });
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [units[0]!, units[1]!],
      destination: { kind: "battlefield", id: destination },
    } satisfies Move);
    expect(field(game, 0).units).toEqual(expect.arrayContaining([units[0], units[1]]));
  });

  it("offers the multi-unit move with a canonical rune payment in legalIntents", () => {
    const game = makeGame(
      {
        p1: {
          base: [unitDef.id, unitDef.id],
          runes: [free("Fury Rune").id],
        },
        p2: { base: [mageseeker.id] },
      },
      defsOf(mageseeker, unitDef, free("Fury Rune")),
    );
    const [mageseekerId] = namedIn(game, "p2", "base", mageseeker.id);
    placeAt(game, 0, "p2", [mageseekerId!]);
    const destination = field(game, 0).card;
    const offer = legalIntents(game.state, "p1", game.defs).find(
      (intent): intent is Extract<IntentInput, { type: "standardMove" }> =>
        intent.type === "standardMove" &&
        intent.destination.kind === "battlefield" &&
        intent.destination.id === destination &&
        intent.unitIds.length === 2,
    );
    expect(offer).toBeDefined();
    expect(offer!.payWith?.length ?? 0).toBeGreaterThan(0);
    game.apply(offer!);
    expect(
      field(game, 0).units.filter((id) => game.state.cards[id]?.controller === "p1"),
    ).toHaveLength(2);
  });
});
