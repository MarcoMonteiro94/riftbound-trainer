import { describe, expect, it } from "vitest";
import { defsOf, driveWith, free, makeGame, namedIn, placeAt, setPool, unitDef } from "./helpers";

const chronobreak = free("Chronobreak");
const pawn = unitDef("chrono-pawn", 3);
const defs = defsOf(chronobreak, pawn);

function stage() {
  const game = makeGame({ p1: { hand: [chronobreak.id], base: [pawn.id] } }, defs);
  const [unit] = namedIn(game, "p1", "base", pawn.id);
  placeAt(game, 0, "p1", [unit!]);
  setPool(game, 2, { fury: 1 });
  game.edit((draft) => {
    draft.runePools.p1.universal = 1;
  });
  return { game, unit: unit! };
}

function play(game: ReturnType<typeof stage>["game"], pay: number, destination: string) {
  game.play(chronobreak.id);
  driveWith(game, (decision) => {
    if (decision.kind === "chooseNumber") return pay;
    if (decision.kind === "chooseObjects") return [decision.options[0]!];
    if (decision.kind === "chooseOption") return destination;
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("Chronobreak: pay any Power; banish that many of your units, each is replayed to the same place or base.", () => {
  it("paying 0 banishes nothing", () => {
    const { game, unit } = stage();
    play(game, 0, "Base");
    expect(game.state.battlefields[0]!.units).toContain(unit);
  });

  it("replays the banished unit to its base when asked", () => {
    const { game } = stage();
    play(game, 1, "Base");
    const placed = namedIn(game, "p1", "base", pawn.id);
    expect(placed).toHaveLength(1);
    expect(game.state.battlefields[0]!.units).toHaveLength(0);
  });

  it("banishing a token ends the effect without error (the token ceases to exist, 186.1)", () => {
    const { game, unit } = stage();
    game.edit((draft) => {
      draft.cards[unit]!.token = true;
    });
    expect(() => play(game, 1, "Base")).not.toThrow();
    expect(game.state.cards[unit]).toBeUndefined();
    expect(game.state.players.p1.banishment).toHaveLength(0);
    expect(game.state.battlefields[0]!.units).toHaveLength(0);
    expect(game.state.chain.items).toHaveLength(0);
  });

  it("replays the banished unit to the same battlefield when asked", () => {
    const { game } = stage();
    play(game, 1, "Same location");
    expect(game.state.battlefields[0]!.units).toHaveLength(1);
    expect(namedIn(game, "p1", "base", pawn.id)).toHaveLength(0);
  });
});
