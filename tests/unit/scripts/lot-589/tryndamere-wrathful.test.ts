import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  applyIntent,
  emptyTurnCounters,
  hasKeyword,
  legalIntents,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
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

describe("Tryndamere - Wrathful: [Ganking] (810, 144.4.c)", () => {
  it("is registered with printed Ganking and can Standard Move battlefield to battlefield", () => {
    expect(CARD_SCRIPTS["Tryndamere - Wrathful"]!.keywords).toEqual([{ id: "ganking" }]);
    const { game, t } = stage();
    placeAt(game, 0, "p1", [t]);
    expect(hasKeyword(game.state, game.defs, t, "ganking", DEFAULT_RULES.effectProviders)).toBe(
      true,
    );

    const destination = game.state.battlefields[1]!.card;
    const moves = legalIntents(game.state, "p1", game.defs).filter(
      (intent) =>
        intent.type === "standardMove" &&
        intent.destination.kind === "battlefield" &&
        intent.destination.id === destination,
    );
    expect(moves).toHaveLength(1);
    const next = applyIntent(game.state, moves[0]!, game.defs).state;
    expect(next.battlefields[1]!.units).toEqual([t]);
    expect(next.cards[t]!.exhausted).toBe(true);
  });
});
