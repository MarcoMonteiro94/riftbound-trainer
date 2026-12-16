import { describe, expect, it } from "vitest";
import type { CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  driveWith,
  makeGame,
  namedIn,
  rejectionOf,
  toTrash,
  type Game,
} from "./helpers";

const spell = def("Heedless Resurrection");
const poro = def("Daring Poro");
const sergeant = def("Vanguard Sergeant");
const defs = defsOf(spell, poro, sergeant);

function stage(trash: "cheap-and-expensive" | "expensive-only"): Game {
  const game = makeGame(
    {
      p1: {
        hand:
          trash === "cheap-and-expensive"
            ? [spell.id, poro.id, sergeant.id]
            : [spell.id, sergeant.id],
        base: [poro.id],
      },
    },
    defs,
  );
  const [cheap] = namedIn(game, "p1", "hand", poro.id);
  const [expensive] = namedIn(game, "p1", "hand", sergeant.id);
  if (trash === "cheap-and-expensive") toTrash(game, cheap!, "p1");
  toTrash(game, expensive!, "p1");
  game.edit((draft) => {
    draft.runePools.p1.energy = 2;
    draft.runePools.p1.power.chaos = 1;
  });
  return game;
}

describe("Heedless Resurrection: [Reaction]. Kill a friendly unit as an additional cost; play a unit from your trash that costs no more Energy and no more Power, ignoring its cost.", () => {
  it("is registered with the Reaction timing, mandatory kill and playCardFrom effect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Heedless Resurrection")).toBe(true);
    expect(CARD_SCRIPTS["Heedless Resurrection"]!.additionalCosts).toMatchObject([
      { id: "kill", cost: { kill: { filter: { type: "unit", controller: "friendly" } } } },
    ]);
    expect(CARD_SCRIPTS["Heedless Resurrection"]!.effect).toMatchObject({
      kind: "playCardFrom",
      from: "trash",
      cost: { ignore: { all: true } },
    });
  });

  it("kills a friendly unit and plays a unit no dearer than it, ignoring its cost", () => {
    const game = stage("cheap-and-expensive");
    game.play(spell.id);
    driveWith(game, (decision) => {
      if (decision.kind !== "chooseObjects") return true;
      const options = decision.options as readonly CardInstanceId[];
      const cheap = options.find((id) => game.state.cards[id]?.defId === poro.id);
      return [cheap ?? options[0]!];
    });
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", sergeant.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "trash", sergeant.id)).toHaveLength(1);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.chaos ?? 0).toBe(0);
  });

  it("can replay the killed unit itself but never one that costs more", () => {
    const game = makeGame({ p1: { hand: [spell.id, sergeant.id], base: [poro.id] } }, defs);
    const [expensive] = namedIn(game, "p1", "hand", sergeant.id);
    toTrash(game, expensive!, "p1");
    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
      draft.runePools.p1.power.chaos = 1;
    });
    game.play(spell.id);
    driveWith(game, (decision) => {
      if (decision.kind !== "chooseObjects") return true;
      const options = decision.options as readonly CardInstanceId[];
      expect(options.some((id) => game.state.cards[id]?.defId === sergeant.id)).toBe(false);
      return [options[0]!];
    });
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", sergeant.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "trash", sergeant.id)).toHaveLength(1);
  });

  it("is illegal without a friendly unit to kill", () => {
    const game = makeGame({ p1: { hand: [spell.id] } }, defs);
    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
      draft.runePools.p1.power.chaos = 1;
    });
    expect(rejectionOf(() => game.play(spell.id)).code).toBe("cannot_pay_cost");
  });
});
