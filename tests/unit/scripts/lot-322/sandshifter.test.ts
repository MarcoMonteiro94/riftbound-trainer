import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const shifter = free("Sandshifter");
const broker = free("Honest Broker");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(shifter, broker, sergeant);

describe("Sandshifter: When you play me, kill an enemy unit with 3 Might or less.", () => {
  it("is registered with the play trigger and the enemy Might filter", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Sandshifter")).toBe(true);
    expect(CARD_SCRIPTS["Sandshifter"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy", might: { op: "lte", value: 3 } },
            count: { exact: 1 },
          },
          { kind: "kill" },
        ],
      },
    });
  });

  it("kills an enemy unit with 3 Might or less and leaves a Might 4 unit alive", () => {
    const game = makeGame(
      {
        p1: { hand: [shifter.id] },
        p2: { base: [broker.id, sergeant.id] },
      },
      defs,
    );
    const [big] = namedIn(game, "p2", "base", sergeant.id);
    game.play(shifter.id);
    resolveAll(game);
    expect(namedIn(game, "p2", "trash", broker.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", sergeant.id)).toEqual([big]);
    expect(namedIn(game, "p1", "base", shifter.id)).toHaveLength(1);
  });

  it("does not kill or ask when every enemy unit has more than 3 Might", () => {
    const game = makeGame(
      {
        p1: { hand: [shifter.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [big] = namedIn(game, "p2", "base", sergeant.id);
    game.play(shifter.id);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(namedIn(game, "p2", "base", sergeant.id)).toEqual([big]);
    expect(namedIn(game, "p1", "base", shifter.id)).toHaveLength(1);
  });
});
