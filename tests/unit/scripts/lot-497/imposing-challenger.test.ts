import { describe, expect, it } from "vitest";
import type { CardDefinition, CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll, settle } from "./helpers";

const challenger = free("Imposing Challenger");
const weak: CardDefinition = {
  id: "weak-unit",
  name: "Weak Unit",
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: [],
};
const strong: CardDefinition = {
  ...weak,
  id: "strong-unit",
  name: "Strong Unit",
  might: 6,
};
const defs = defsOf(challenger, weak, strong);

function moveAndAnswer(accept: boolean) {
  const game = makeGame(
    {
      p1: { base: [challenger.id] },
      p2: { base: [weak.id, strong.id] },
    },
    defs,
  );
  const [unit] = namedIn(game, "p1", "base", challenger.id);
  const [small] = namedIn(game, "p2", "base", weak.id);
  const [big] = namedIn(game, "p2", "base", strong.id);
  placeAt(game, 0, "p2", [small!, big!]);
  const fields = game.state.battlefields.map((bf) => bf.card);
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [unit!],
    destination: { kind: "battlefield", id: fields[0]! },
  });
  settle(game);
  const seen: string[] = [];
  for (let guard = 0; guard < 20; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision === null) {
      if (game.state.chain.items.length === 0) break;
      game.passBoth();
      continue;
    }
    seen.push(decision.kind);
    if (decision.kind === "yesNo") {
      game.decide(accept);
      continue;
    }
    if (decision.kind === "chooseObjects") {
      const options = decision.options as readonly CardInstanceId[];
      // Only the weaker enemy at this battlefield is a legal choice.
      expect(options).toEqual([small!]);
      game.decide([small!]);
      continue;
    }
    if (decision.kind === "chooseLocation") {
      const options = decision.options as readonly string[];
      // Only the other battlefield: not the current one nor the Base.
      expect(options).toEqual([fields[1]!]);
      game.decide(options[0]!);
      continue;
    }
    throw new Error(`Unexpected decision ${decision.kind}`);
  }
  resolveAll(game);
  return { game, unit: unit!, small: small!, big: big!, fields, seen };
}

describe("Imposing Challenger: When I move, you may move an enemy unit here with less Might than me to a different battlefield.", () => {
  it("is registered with the move trigger, Might filter and chosen battlefield filter", () => {
    expect(CARD_SCRIPTS["Imposing Challenger"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: {
                type: "unit",
                controller: "enemy",
                location: "here",
                mightBelowSource: true,
              },
            },
            {
              kind: "move",
              to: "chosen",
              filter: { type: "battlefield", notAtEventLocation: "to" },
            },
          ],
        },
      },
    });
  });

  it("accepting moves only the weaker enemy here to a different battlefield", () => {
    const { game, small, big, fields } = moveAndAnswer(true);
    expect(game.state.battlefields[0]!.units).not.toContain(small);
    expect(game.state.battlefields[1]!.units).toContain(small);
    expect(game.state.battlefields[0]!.units).toContain(big);
    expect(game.state.battlefields[1]!.card).toBe(fields[1]);
  });

  it("declining leaves the weaker enemy where it is", () => {
    const { game, small } = moveAndAnswer(false);
    expect(game.state.battlefields[0]!.units).toContain(small);
    expect(game.state.battlefields[1]!.units).not.toContain(small);
  });
});
