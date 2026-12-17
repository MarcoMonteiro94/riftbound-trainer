import { describe, expect, it } from "vitest";
import { hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  baseOf,
  defsOf,
  free,
  makeGame,
  opponentsTurn,
  optionsOf,
  rejectionOf,
  toBattlefield,
  type Game,
} from "./helpers";

const star = free("Falling Star");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(star, sergeant, poro);

/** Plays Falling Star, choosing the first target and then the second after the first deal. */
function castStar(game: Game, first: string, second: string | null) {
  game.play(star.id);
  if (game.state.pendingDecision) game.decide([first]);
  game.passBoth();
  if (game.state.pendingDecision) game.decide(second === null ? [] : [second]);
}

describe("Falling Star: Do this 2 times: Deal 3 to a unit.", () => {
  it("is registered and has no [Action] or [Reaction]", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Falling Star")).toBe(true);
    expect(star.keywords ?? []).toEqual([]);
  });

  it("rejects the play with no unit on the board", () => {
    const game = makeGame({ p1: { hand: [star.id] } }, defs);
    expect(rejectionOf(() => game.play(star.id)).code).toBe("no_legal_targets");
  });

  it("asks the first target when played and the second only after the first deal", () => {
    const game = makeGame(
      { p1: { hand: [star.id] }, p2: { base: [sergeant.id, sergeant.id] } },
      defs,
    );
    const [a, b] = baseOf(game, "p2");
    game.play(star.id);
    expect([...optionsOf(game)].sort()).toEqual([a!, b!].sort());
    game.decide([a!]);
    // The spell is on the chain: the second target is not chosen yet.
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.chain.items).toHaveLength(1);
    expect(game.state.cards[a!]).toMatchObject({ damage: 0 });
    expect(game.state.cards[b!]).toMatchObject({ damage: 0 });

    game.passBoth();
    // The first deal has happened; now the second target is chosen.
    expect(game.state.cards[a!]).toMatchObject({ damage: 3 });
    expect(game.state.cards[b!]).toMatchObject({ damage: 0 });
    expect([...optionsOf(game)].sort()).toEqual([a!, b!].sort());
    game.decide([b!]);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.chain.items).toHaveLength(0);
    expect(game.state.cards[a!]).toMatchObject({ damage: 3 });
    expect(game.state.cards[b!]).toMatchObject({ damage: 3 });
  });

  it("marks the first deal before the second choice, and the same unit may be chosen again", () => {
    const game = makeGame(
      {
        p1: { hand: [star.id] },
        p2: { base: [poro.id, sergeant.id] },
      },
      defs,
    );
    const [small, big] = baseOf(game, "p2");
    game.play(star.id);
    game.decide([small!]);
    game.passBoth();
    // The first deal is already marked; the lethal unit only dies in the Cleanup after resolution.
    expect(game.state.cards[small!]).toMatchObject({ damage: 3 });
    expect([...optionsOf(game)].sort()).toEqual([small!, big!].sort());
    game.decide([small!]);
    expect(game.state.cards[small!]).toBeUndefined();
    expect(game.state.cards[big!]).toMatchObject({ damage: 0 });
  });

  it("both deals may hit the same unit: 6 damage kills a 4-Might unit", () => {
    const game = makeGame({ p1: { hand: [star.id] }, p2: { base: [sergeant.id] } }, defs);
    const unit = baseOf(game, "p2")[0]!;
    game.play(star.id);
    game.passBoth();
    expect(game.state.pendingDecision).toBeNull();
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
    castStar(game, mine!, enemy!);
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
      castStar(game, a!, b!);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
