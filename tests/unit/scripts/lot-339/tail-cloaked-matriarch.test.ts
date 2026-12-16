import { describe, expect, it } from "vitest";
import { legalIntents, type CardDefinition, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  driveWith,
  makeGame,
  namedIn,
  resolveAll,
  setPool,
  toTrash,
  type Game,
} from "./helpers";

const matriarch = def("Tail-Cloaked Matriarch");

const unit = (
  id: string,
  energyCost: number,
  powerCost: readonly ("chaos" | "fury")[],
): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: ["chaos"],
  energyCost,
  powerCost,
  might: 3,
  tags: [],
});

const cheap = unit("cheap", 3, ["chaos"]);
const tooExpensive = unit("expensive", 4, []);
const tooMuchPower = unit("two-power", 1, ["chaos", "chaos"]);
const defs = defsOf(matriarch, cheap, tooExpensive, tooMuchPower);

function stage(accept: boolean, withValidUnit = true): Game {
  const game = makeGame(
    {
      p1: {
        hand: [
          matriarch.id,
          ...(withValidUnit ? [cheap.id] : []),
          tooExpensive.id,
          tooMuchPower.id,
        ],
      },
    },
    defs,
  );
  const hand = namedIn(game, "p1", "hand", cheap.id);
  for (const id of hand) toTrash(game, id, "p1");
  const expensive = namedIn(game, "p1", "hand", tooExpensive.id);
  for (const id of expensive) toTrash(game, id, "p1");
  const twoPower = namedIn(game, "p1", "hand", tooMuchPower.id);
  for (const id of twoPower) toTrash(game, id, "p1");
  setPool(game, 4);
  game.play(matriarch.id);
  resolveAll(game);
  const [matriarchId] = namedIn(game, "p1", "base", matriarch.id) as [CardInstanceId];
  setPool(game, 2, { chaos: 1 });
  const intent = legalIntents(game.state, "p1", game.defs).find(
    (candidate) =>
      candidate.type === "activateAbility" &&
      candidate.sourceId === matriarchId &&
      candidate.abilityId === "kw:empower:0",
  );
  expect(intent).toBeDefined();
  game.apply(intent!);
  driveWith(game, (decision) => {
    if (decision.kind === "yesNo") return accept;
    if (decision.kind === "chooseObjects") {
      const options = decision.options as readonly CardInstanceId[];
      return [options[0]!];
    }
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return game;
}

describe("Tail-Cloaked Matriarch: [Empower] [2][Chaos]; when Empowered, you may play a cheap-enough unit from your trash to your base ignoring its cost.", () => {
  it("is registered with the Empower cost, send-away optional trigger and playCardFrom filter", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Tail-Cloaked Matriarch")).toBe(true);
    expect(CARD_SCRIPTS["Tail-Cloaked Matriarch"]!.keywords).toEqual([
      { id: "empower", value: { energy: 2, power: ["chaos"] } },
    ]);
    expect(CARD_SCRIPTS["Tail-Cloaked Matriarch"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "becameEmpowered", filter: { self: true } },
      optional: true,
      effect: {
        kind: "playCardFrom",
        from: "trash",
        cost: { ignore: { all: true } },
        location: "base",
      },
    });
  });

  it("plays the valid unit to base ignoring its cost and leaves units over the cost limits in the trash", () => {
    const game = stage(true);
    expect(namedIn(game, "p1", "base", cheap.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", cheap.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "trash", tooExpensive.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", tooMuchPower.id)).toHaveLength(1);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.chaos ?? 0).toBe(0);
  });

  it("declining the may leaves the unit in the trash", () => {
    const game = stage(false);
    expect(namedIn(game, "p1", "trash", cheap.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", cheap.id)).toHaveLength(0);
  });

  it("plays nothing when only units over the cost limits are in the trash", () => {
    const game = stage(true, false);
    expect(namedIn(game, "p1", "trash", tooExpensive.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", tooMuchPower.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", cheap.id)).toHaveLength(0);
  });
});
