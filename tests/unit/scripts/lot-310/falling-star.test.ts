import { describe, expect, it } from "vitest";
import { hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  baseOf,
  cast,
  defsOf,
  free,
  makeGame,
  opponentsTurn,
  optionsOf,
  rejectionOf,
  toBattlefield,
} from "./helpers";

const star = free("Falling Star");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(star, sergeant, poro);

describe("Falling Star: Deal 3 to a unit. Deal 3 to a unit.", () => {
  it("is registered and has no [Action] or [Reaction]", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Falling Star")).toBe(true);
    expect(star.keywords ?? []).toEqual([]);
  });

  it("rejects the play with no unit on the board", () => {
    const game = makeGame({ p1: { hand: [star.id] } }, defs);
    expect(rejectionOf(() => game.play(star.id)).code).toBe("no_legal_targets");
  });

  it("chooses two targets separately and deals 3 to each", () => {
    const game = makeGame(
      { p1: { hand: [star.id] }, p2: { base: [sergeant.id, sergeant.id] } },
      defs,
    );
    const [a, b] = baseOf(game, "p2");
    game.play(star.id);
    expect([...optionsOf(game)].sort()).toEqual([a!, b!].sort());
    game.decide([a!]);
    expect([...optionsOf(game)].sort()).toEqual([a!, b!].sort());
    game.decide([b!]);
    game.passBoth();
    expect(game.state.cards[a!]).toMatchObject({ damage: 3 });
    expect(game.state.cards[b!]).toMatchObject({ damage: 3 });
  });

  it("both deals may hit the same unit: 6 damage kills a 4-Might unit", () => {
    const game = makeGame({ p1: { hand: [star.id] }, p2: { base: [sergeant.id] } }, defs);
    const unit = baseOf(game, "p2")[0]!;
    cast(game, star.id);
    expect(game.state.cards[unit]).toBeUndefined();
    expect(game.state.players.p2.trash.map((id) => game.state.cards[id]!.defId)).toEqual([
      sergeant.id,
    ]);
  });

  it("can hit a friendly unit at a battlefield too", () => {
    const game = makeGame(
      { p1: { hand: [star.id], base: [sergeant.id] }, p2: { base: [poro.id] } },
      defs,
    );
    const [mine] = baseOf(game, "p1");
    const [enemy] = baseOf(game, "p2");
    toBattlefield(game, mine!, 0);
    cast(game, star.id, [[mine!], [enemy!]]);
    expect(game.state.cards[mine!]).toMatchObject({ damage: 3 });
    expect(game.state.battlefields[0]!.units).toContain(mine);
    expect(game.state.cards[enemy!]).toBeUndefined();
  });

  it("has no timing keyword: not in the opponent's turn", () => {
    const game = makeGame({ p1: { hand: [star.id] }, p2: { base: [sergeant.id] } }, defs);
    opponentsTurn(game);
    expect(rejectionOf(() => game.play(star.id)).code).toBe("invalid_timing");
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = makeGame(
        { p1: { hand: [star.id] }, p2: { base: [sergeant.id, sergeant.id] } },
        defs,
      );
      const [a, b] = baseOf(game, "p2");
      cast(game, star.id, [[a!], [b!]]);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
