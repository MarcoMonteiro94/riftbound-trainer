import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  resolveAll,
  setPool,
  type Game,
} from "./helpers";

const inspector = free("Safety Inspector");
const poro = free("Daring Poro");
const defs = defsOf(inspector, poro);

function playInspector(options: { xp: number; own?: boolean; enemy?: boolean }): Game {
  const game = makeGame(
    {
      p1: {
        hand: [inspector.id],
        base: options.own === false ? [] : [poro.id],
      },
      p2: { base: options.enemy === false ? [] : [poro.id] },
    },
    defs,
  );
  setPool(game, 5, { order: 1 });
  game.edit((draft) => {
    draft.players.p1.xp = options.xp;
  });
  game.play(inspector.id);
  if (options.xp >= 3) {
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    answer(game, true);
  }
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") return [decision.options[0]!];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return game;
}

describe("Safety Inspector: pay 3 XP as an additional cost; when I play me, each player must kill one of their units, unless you paid so you don't.", () => {
  it("is registered with the optional XP cost and the on-play kill trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Safety Inspector")).toBe(true);
    expect(CARD_SCRIPTS["Safety Inspector"]!.additionalCosts).toMatchObject([
      { id: "xp", optional: true, cost: { spendXp: 3 } },
    ]);
    expect(CARD_SCRIPTS["Safety Inspector"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
    });
  });

  it("when the XP cost is paid, only the opponent kills a unit", () => {
    const game = playInspector({ xp: 3 });
    expect(game.state.players.p1.xp).toBe(0);
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", poro.id)).toHaveLength(0);
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", inspector.id)).toHaveLength(1);
  });

  it("without paying, each player kills one of their units", () => {
    const game = playInspector({ xp: 0 });
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(0);
    expect(namedIn(game, "p2", "base", poro.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", inspector.id)).toHaveLength(1);
  });

  it("does not offer the XP cost below 3 XP and skips a player with no units", () => {
    const broke = makeGame(
      { p1: { hand: [inspector.id], base: [poro.id] }, p2: { base: [poro.id] } },
      defs,
    );
    setPool(broke, 5, { order: 1 });
    broke.edit((draft) => {
      draft.players.p1.xp = 0;
    });
    const [ownPoro] = namedIn(broke, "p1", "base", poro.id);
    broke.play(inspector.id);
    expect(broke.state.pendingDecision?.kind).not.toBe("yesNo");
    driveWith(broke, (decision) => {
      if (decision.kind !== "chooseObjects") return true;
      return decision.options.includes(ownPoro!) ? [ownPoro!] : [decision.options[0]!];
    });
    expect(broke.state.players.p1.xp).toBe(0);
    expect(namedIn(broke, "p1", "trash", poro.id)).toHaveLength(1);
    expect(namedIn(broke, "p2", "trash", poro.id)).toHaveLength(1);

    const onlyOwn = playInspector({ xp: 3, enemy: false });
    expect(namedIn(onlyOwn, "p1", "base", poro.id)).toHaveLength(1);
    expect(namedIn(onlyOwn, "p1", "base", inspector.id)).toHaveLength(1);
  });

  it("without paying, a player with no other unit must kill Safety Inspector itself", () => {
    const game = makeGame({ p1: { hand: [inspector.id] }, p2: { base: [poro.id] } }, defs);
    setPool(game, 5, { order: 1 });
    game.play(inspector.id);
    driveWith(game, (decision) => {
      if (decision.kind !== "chooseObjects") return true;
      return [decision.options[0]!];
    });
    expect(namedIn(game, "p1", "base", inspector.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "trash", inspector.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(1);
  });

  it("with the XP paid and no enemy unit, nobody dies", () => {
    const game = playInspector({ xp: 3, enemy: false });
    resolveAll(game);
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", inspector.id)).toHaveLength(1);
    expect(game.state.players.p2.trash).toHaveLength(0);
  });
});
