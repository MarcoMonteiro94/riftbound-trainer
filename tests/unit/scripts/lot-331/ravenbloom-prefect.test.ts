import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { answer, defsOf, free, makeGame, namedIn, resolveAll, settle } from "./helpers";

const prefect = free("Ravenbloom Prefect");
const gear = free("Hunter's Machete");
const poro = free("Daring Poro");
const defs = defsOf(prefect, gear, poro);

function playGear(seat: "p1" | "p2", acceptMay: boolean) {
  const game = makeGame(
    {
      p1: { base: [prefect.id, poro.id], hand: seat === "p1" ? [gear.id] : [] },
      p2: { hand: seat === "p2" ? [gear.id] : [], base: seat === "p1" ? [poro.id] : [] },
    },
    defs,
  );
  if (seat === "p2") {
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.turn.phase = "main";
      draft.chain.priority = "p2";
    });
  }
  game.play(gear.id, { seat });
  settle(game);
  if (game.state.pendingDecision?.kind === "yesNo") {
    expect(game.state.pendingDecision.seat).toBe("p1");
    answer(game, acceptMay);
  }
  resolveAll(game);
  return { game, gearDefId: gear.id };
}

describe("Ravenbloom Prefect: When an opponent plays a gear, you may banish me to banish it.", () => {
  it("is registered with the opponent-gear trigger and the banish-self cost", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Ravenbloom Prefect")).toBe(true);
    expect(CARD_SCRIPTS["Ravenbloom Prefect"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      optional: true,
      trigger: { event: "cardPlayed", player: "opponent", filter: { type: "gear" } },
      cost: { banishSelf: true },
      effect: { kind: "banish", target: { bound: "it" } },
    });
  });

  it("banishes both itself and the gear an opponent played", () => {
    const { game } = playGear("p2", true);
    expect(namedIn(game, "p1", "banishment", prefect.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "banishment", gear.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", gear.id)).toHaveLength(0);
  });

  it("declining leaves both in play", () => {
    const { game } = playGear("p2", false);
    expect(namedIn(game, "p1", "base", prefect.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", gear.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "banishment", prefect.id)).toHaveLength(0);
  });

  it("does not trigger when its controller plays the gear", () => {
    const { game } = playGear("p1", true);
    expect(namedIn(game, "p1", "base", prefect.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", gear.id)).toHaveLength(1);
  });
});
