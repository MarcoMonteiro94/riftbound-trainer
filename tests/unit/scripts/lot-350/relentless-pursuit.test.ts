import { describe, expect, it } from "vitest";
import type { CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  conquerWith,
  def,
  defsOf,
  driveWith,
  dummy,
  free,
  makeGame,
  namedIn,
  opponentsTurn,
  placeAt,
  rejectionOf,
} from "./helpers";

const relentless = free("Relentless Pursuit");
const unit = dummy("pursuit-unit", 2);
const equipment = free("Brutalizer");
const defs = defsOf(relentless, unit, equipment);

function stage(extra: { equipment?: boolean } = {}) {
  const game = makeGame(
    {
      p1: {
        hand: [relentless.id],
        base: extra.equipment === true ? [unit.id, equipment.id] : [unit.id],
      },
    },
    defs,
  );
  const [unitId] = namedIn(game, "p1", "base", unit.id);
  const [equipmentId] = extra.equipment === true ? namedIn(game, "p1", "base", equipment.id) : [];
  return { game, unitId: unitId!, equipmentId };
}

describe('Relentless Pursuit: [Action] Move a friendly unit. You may attach an Equipment with the same controller to it. This turn, that unit has "When I conquer, you may move me to my base."', () => {
  it("is registered with the printed Action timing and the delayed conquered trigger", () => {
    expect(def("Relentless Pursuit").keywords).toEqual([{ id: "action" }]);
    expect(CARD_SCRIPTS["Relentless Pursuit"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "unit", controller: "friendly" },
          count: { exact: 1 },
          bind: "unit",
        },
        { kind: "move", units: { bound: "unit" }, to: "chosen" },
        {
          kind: "if",
          then: {
            kind: "may",
            step: {
              kind: "sequence",
              steps: [
                {
                  kind: "choose",
                  filter: {
                    type: "gear",
                    tags: ["Equipment"],
                    sameControllerAs: { bound: "unit" },
                  },
                  bind: "equipment",
                },
                { kind: "attach", card: { bound: "equipment" }, to: { bound: "unit" } },
              ],
            },
          },
        },
        {
          kind: "createDelayed",
          delayed: {
            window: { duration: "thisTurn" },
            ability: {
              kind: "passive",
              effects: [
                {
                  affects: { bound: "unit" },
                  op: {
                    kind: "grantAbility",
                    ability: {
                      kind: "triggered",
                      trigger: { event: "scored", method: "conquer", filter: { self: true } },
                      effect: {
                        kind: "may",
                        step: { kind: "move", units: "self", to: "base" },
                      },
                    },
                  },
                  duration: "thisTurn",
                },
              ],
            },
          },
        },
      ],
    });
  });

  it("moves a friendly unit to the chosen battlefield and does not ask to attach without Equipment", () => {
    const { game, unitId } = stage();
    game.play(relentless.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [unitId];
      if (decision.kind === "chooseLocation") {
        const options = decision.options as readonly string[];
        return options.find((option) => option !== "base") ?? options[0]!;
      }
      if (decision.kind === "yesNo") throw new Error("No Equipment to attach: no may question");
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.battlefields.some((bf) => bf.units.includes(unitId))).toBe(true);
    expect(game.state.players.p1.base).not.toContain(unitId);
  });

  it("may attach an Equipment with the same controller, and declining leaves it detached", () => {
    const attach = stage({ equipment: true });
    attach.game.play(relentless.id);
    driveWith(attach.game, (decision) => {
      if (decision.kind === "chooseObjects") {
        const options = decision.options as readonly CardInstanceId[];
        return [options.includes(attach.unitId) ? attach.unitId : attach.equipmentId];
      }
      if (decision.kind === "chooseLocation") {
        const options = decision.options as readonly string[];
        return options[0]!;
      }
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(attach.game.state.cards[attach.equipmentId!]!.attachedTo).toBe(attach.unitId);
    expect(attach.game.state.cards[attach.unitId]!.attachments).toContain(attach.equipmentId);

    const decline = stage({ equipment: true });
    decline.game.play(relentless.id);
    driveWith(decline.game, (decision) => {
      if (decision.kind === "chooseObjects") {
        const options = decision.options as readonly CardInstanceId[];
        return [options.includes(decline.unitId) ? decline.unitId : decline.equipmentId];
      }
      if (decision.kind === "chooseLocation") {
        const options = decision.options as readonly string[];
        return options[0]!;
      }
      if (decision.kind === "yesNo") return false;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(decline.game.state.cards[decline.equipmentId!]!.attachedTo).toBeUndefined();
  });

  it("rejects without a friendly unit and cannot be played on the opponent's turn", () => {
    const none = makeGame({ p1: { hand: [relentless.id] } }, defs);
    expect(rejectionOf(() => none.play(relentless.id)).code).toBe("no_legal_targets");

    const theirTurn = makeGame({ p1: { hand: [relentless.id], base: [unit.id] } }, defs);
    opponentsTurn(theirTurn);
    expect(rejectionOf(() => theirTurn.play(relentless.id)).code).toBe("invalid_timing");
  });

  it('grants "When I conquer, you may move me to my base" this turn', () => {
    const game = makeGame(
      {
        p1: { hand: [relentless.id], base: [unit.id] },
      },
      defs,
    );
    const [unitId] = namedIn(game, "p1", "base", unit.id);
    placeAt(game, 0, "p1", [unitId!]);
    game.play(relentless.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [unitId!];
      if (decision.kind === "chooseLocation") return "base";
      if (decision.kind === "yesNo") throw new Error("No Equipment: no may question");
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", unit.id)).toEqual([unitId]);

    conquerWith(game, [unitId!], 1);
    driveWith(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      if (decision.kind === "chooseObjects") {
        const options = decision.options as readonly CardInstanceId[];
        return [options[0]!];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", unit.id)).toEqual([unitId]);
    expect(game.state.battlefields[1]!.units).toEqual([]);
  });

  it("the conquer trigger is optional", () => {
    const decline = makeGame(
      {
        p1: { hand: [relentless.id], base: [unit.id] },
      },
      defs,
    );
    const [declineUnit] = namedIn(decline, "p1", "base", unit.id);
    placeAt(decline, 0, "p1", [declineUnit!]);
    decline.play(relentless.id);
    driveWith(decline, (decision) => {
      if (decision.kind === "chooseObjects") return [declineUnit!];
      if (decision.kind === "chooseLocation") return "base";
      if (decision.kind === "yesNo") throw new Error("No Equipment: no may question");
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    conquerWith(decline, [declineUnit!], 1);
    driveWith(decline, (decision) => {
      if (decision.kind === "yesNo") return false;
      if (decision.kind === "chooseObjects") {
        const options = decision.options as readonly CardInstanceId[];
        return [options[0]!];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(decline.state.battlefields[1]!.units).toEqual([declineUnit]);
    expect(namedIn(decline, "p1", "base", unit.id)).toHaveLength(0);
  });
});
