import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { defsOf, free, makeGame, namedIn, resolveAll, rune } from "./helpers";

const orianna = free("Orianna - Lady of Clockwork");
const gear = (id: string, energyCost: number): CardDefinition => ({
  id,
  name: id,
  type: "gear",
  domains: ["order"],
  energyCost,
  powerCost: [],
  tags: [],
});
const heavy = gear("orianna-heavy", 3);
const light = gear("orianna-light", 1);
const filler = free("Gust");
const defs = defsOf(orianna, heavy, light, filler, rune);

function stage() {
  const game = makeGame(
    {
      p1: {
        legend: orianna.id,
        base: [heavy.id, light.id, rune.id],
        mainDeck: Array<string>(8).fill(filler.id),
      },
      p2: { mainDeck: Array<string>(8).fill(filler.id) },
    },
    defs,
  );
  return {
    game,
    heavy: namedIn(game, "p1", "base", heavy.id)[0]!,
    light: namedIn(game, "p1", "base", light.id)[0]!,
  };
}

/** Goes through p1's end, p2's turn and into p1's next Main Phase, answering the trigger. */
function nextMainPhase(game: ReturnType<typeof stage>["game"], pay: boolean, pick: string) {
  game.apply({ type: "endTurn", seat: "p1" } as never);
  game.apply({ type: "endTurn", seat: "p2" } as never);
  for (let guard = 0; guard < 10; guard++) {
    const decision = game.state.pendingDecision;
    if (decision === null) break;
    if (decision.kind === "yesNo") {
      const [runeId] = namedIn(game, "p1", "base", rune.id);
      game.decide(pay, pay ? { payWith: [{ runeId: runeId!, ability: "exhaust" }] } : undefined);
    } else if (decision.kind === "chooseObjects") game.decide([pick]);
    else throw new Error(`Unexpected decision ${decision.kind}`);
  }
  resolveAll(game);
}

const unitGears = (game: ReturnType<typeof stage>["game"]) =>
  game.state.effects
    .filter((effect) => effect.op.kind === "unitGear")
    .map((effect) => ({ target: effect.target, might: (effect.op as { might: number }).might }));

describe("Orianna - Lady of Clockwork: at the start of your Main Phase, pay [1] to turn a friendly gear into a unit gear with Might equal to its Energy cost.", () => {
  it("makes the chosen gear a unit gear with Might equal to its Energy cost", () => {
    const { game, heavy: chosen } = stage();
    nextMainPhase(game, true, chosen);
    expect(unitGears(game)).toEqual([{ target: chosen, might: 3 }]);
  });

  it("does nothing when the payment is declined", () => {
    const { game, heavy: chosen } = stage();
    nextMainPhase(game, false, chosen);
    expect(unitGears(game)).toEqual([]);
  });

  it("replaces the previous choice when she picks another gear", () => {
    const { game, heavy: first, light: second } = stage();
    nextMainPhase(game, true, first);
    nextMainPhase(game, true, second);
    expect(unitGears(game)).toEqual([{ target: second, might: 1 }]);
  });
});
