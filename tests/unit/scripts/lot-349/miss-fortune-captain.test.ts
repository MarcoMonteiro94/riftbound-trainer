import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  resolveAll,
  setExhausted,
  settle,
  type Game,
} from "./helpers";

const mf = free("Miss Fortune - Captain");
const poro = free("Daring Poro");
const defs = defsOf(mf, poro);

function stage(withOther = true) {
  const game = makeGame(
    {
      p1: { base: [mf.id, ...(withOther ? [poro.id] : [])] },
    },
    defs,
  );
  game.edit((draft) => {
    for (const bf of draft.battlefields) bf.controller = "p1";
  });
  const [mfId] = namedIn(game, "p1", "base", mf.id);
  const [other] = namedIn(game, "p1", "base", poro.id);
  if (other) setExhausted(game, other, true);
  return { game, mfId: mfId!, other: other ?? null };
}

function move(game: Game, id: string, index: number) {
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [id],
    destination: { kind: "battlefield", id: game.state.battlefields[index]!.card },
  });
  settle(game);
}

describe("Miss Fortune - Captain: [Accelerate]. [Ganking]. The first time I move each turn, you may ready something else that's exhausted.", () => {
  it("is registered with Accelerate, Ganking and the first-Move trigger", () => {
    expect(CARD_SCRIPTS["Miss Fortune - Captain"]!.keywords).toEqual([
      { id: "accelerate" },
      { id: "ganking" },
    ]);
    expect(CARD_SCRIPTS["Miss Fortune - Captain"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      limit: { per: "turn", times: 1 },
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: { kind: "may" },
    });
  });

  it("may ready another exhausted object, and declining keeps it exhausted", () => {
    for (const accept of [true, false]) {
      const { game, mfId, other } = stage();
      move(game, mfId, 0);
      let choices = 0;
      driveWith(game, (decision) => {
        if (decision.kind === "chooseObjects") return [other!];
        if (decision.kind === "yesNo") return accept;
        throw new Error(`Unexpected decision ${decision.kind}`);
      });
      choices += 1;
      resolveAll(game);
      expect(choices).toBe(1);
      expect(game.state.cards[other!]!.exhausted).toBe(!accept);
    }
  });

  it("excludes Miss Fortune herself and only triggers on the first Move each turn", () => {
    const { game, mfId, other } = stage();
    move(game, mfId, 0);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        expect(decision.options as readonly string[]).not.toContain(mfId);
        return [other!];
      }
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    resolveAll(game);
    expect(game.state.cards[other!]!.exhausted).toBe(false);

    // Second Move this turn: no new trigger even after exhausting the other object again.
    setExhausted(game, other!, true);
    setExhausted(game, mfId, false);
    move(game, mfId, 1);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.cards[other!]!.exhausted).toBe(true);
  });

  it("does nothing when there is no other exhausted object", () => {
    const { game, mfId } = stage(false);
    move(game, mfId, 0);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(game.state.cards[mfId]!.exhausted).toBe(true);
  });
});
