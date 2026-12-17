import { describe, expect, it } from "vitest";
import { emptyTurnCounters, type CardInstanceId } from "@/lib/sim/engine";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  pingSpell,
  placeAt,
  resolveAll,
} from "./helpers";

const tryndamere = free("Tryndamere - Wrathful");
const defs = defsOf(tryndamere, pingSpell);

function stage(hand = 4) {
  const game = makeGame(
    { p1: { hand: Array(hand).fill(pingSpell.id), base: [tryndamere.id] } },
    defs,
  );
  const [t] = namedIn(game, "p1", "base", tryndamere.id);
  return { game, t: t! };
}

function ping(game: ReturnType<typeof stage>["game"], target: CardInstanceId) {
  game.play(pingSpell.id);
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") return [target];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  resolveAll(game);
}

const buffs = (game: ReturnType<typeof stage>["game"], id: CardInstanceId) =>
  game.state.cards[id]!.counters?.buff ?? 0;

describe("Tryndamere - Wrathful: grows when damaged at a battlefield; the third play each turn scores", () => {
  it("does nothing when he is not at a battlefield", () => {
    const { game, t } = stage();
    ping(game, t);
    expect(buffs(game, t)).toBe(0);
    expect(game.state.players.p1.points).toBe(0);
  });

  it("gets a +1 might counter each time he is dealt damage, and scores on the third play only", () => {
    const { game, t } = stage();
    placeAt(game, 0, "p1", [t]);
    ping(game, t);
    expect(buffs(game, t)).toBe(1);
    ping(game, t);
    expect(game.state.players.p1.points).toBe(0);
    ping(game, t);
    expect(game.state.players.p1.points).toBe(1);
    ping(game, t);
    expect(game.state.players.p1.points).toBe(1);
    expect(game.state.turnCounters.abilityPlayed).toBeDefined();
  });

  it("starts the per-ability count empty each turn", () => {
    expect(emptyTurnCounters().abilityPlayed).toEqual({});
  });
});
