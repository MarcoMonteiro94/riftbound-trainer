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

/**
 * Plays Falling Star and lets the spell resolve into its two Reflexive
 * Triggers (388.1.a). Each trigger chooses its own target when it is
 * finalized, oldest first (337.1.b); the newest resolves first (340.1).
 */
function castStar(game: Game, first: string | null, second: string | null) {
  game.play(star.id);
  game.passBoth();
  if (first !== null) {
    expect(optionsOf(game)).toEqual(expect.arrayContaining([first]));
    game.decide([first]);
  }
  if (second !== null) {
    expect(optionsOf(game)).toEqual(expect.arrayContaining([second]));
    game.decide([second]);
  }
  // Each ability resolves in its own window, with a Cleanup between them.
  while (game.state.chain.items.length > 0) game.passBoth();
}

describe("Falling Star: Do this 2 times: Deal 3 to a unit. (388.1.a, 429.5.d)", () => {
  it("is registered and has no [Action] or [Reaction]", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Falling Star")).toBe(true);
    expect(star.keywords ?? []).toEqual([]);
  });

  it("has no target on the spell itself: it can be played with no unit on the board", () => {
    const game = makeGame({ p1: { hand: [star.id] } }, defs);
    game.play(star.id);
    expect(game.state.pendingDecision).toBeNull();
    game.passBoth();
    game.passBoth();
    expect(game.state.chain.items).toHaveLength(0);
    expect(game.state.players.p1.trash.map((id) => game.state.cards[id]!.defId)).toEqual([star.id]);
  });

  it("creates two Reflexive Triggers, each choosing and resolving its own target (388.1.a)", () => {
    const game = makeGame(
      { p1: { hand: [star.id] }, p2: { base: [sergeant.id, sergeant.id] } },
      defs,
    );
    const [a, b] = baseOf(game, "p2");
    game.play(star.id);
    // The spell has no target; the two abilities are created when it resolves.
    expect(game.state.pendingDecision).toBeNull();
    game.passBoth();
    expect([...optionsOf(game)].sort()).toEqual([a!, b!].sort());
    game.decide([a!]);
    expect([...optionsOf(game)].sort()).toEqual([a!, b!].sort());
    game.decide([b!]);
    expect(game.state.chain.items).toHaveLength(2);
    expect(game.state.cards[a!]).toMatchObject({ damage: 0 });
    expect(game.state.cards[b!]).toMatchObject({ damage: 0 });

    // The newest item (the second one created) resolves first, in its own window.
    game.passBoth();
    expect(game.state.cards[a!]).toMatchObject({ damage: 0 });
    expect(game.state.cards[b!]).toMatchObject({ damage: 3 });
    expect(game.state.chain.items).toHaveLength(1);

    // The other item resolves in its own window afterwards.
    game.passBoth();
    expect(game.state.cards[a!]).toMatchObject({ damage: 3 });
    expect(game.state.chain.items).toHaveLength(0);
  });

  it("runs a Cleanup between the two abilities: a dead target is skipped", () => {
    const game = makeGame(
      { p1: { hand: [star.id] }, p2: { base: [sergeant.id, poro.id] } },
      defs,
    );
    const [sarge] = baseOf(game, "p2").filter((id) => game.state.cards[id]!.defId === sergeant.id);
    const [small] = baseOf(game, "p2").filter((id) => game.state.cards[id]!.defId === poro.id);
    // Oldest item picks the Sergeant; newest picks the 2-Might Poro.
    castStar(game, sarge!, small!);
    expect(game.state.cards[small!]).toBeUndefined();
    expect(game.state.cards[sarge!]).toMatchObject({ damage: 3 });
    expect(game.state.chain.items).toHaveLength(0);
    expect(
      game.state.players.p2.trash.filter((id) => game.state.cards[id]?.defId === poro.id),
    ).toHaveLength(1);
  });

  it("if both abilities choose the same 2-Might Poro, the newer kills it and the older skips", () => {
    const game = makeGame(
      { p1: { hand: [star.id] }, p2: { base: [poro.id, poro.id] } },
      defs,
    );
    const [a, b] = baseOf(game, "p2");
    game.play(star.id);
    game.passBoth();
    expect([...optionsOf(game)].sort()).toEqual([a!, b!].sort());
    game.decide([a!]);
    game.decide([a!]);
    game.passBoth();
    expect(game.state.cards[a!]).toBeUndefined();
    expect(game.state.cards[b!]).toMatchObject({ damage: 0 });
    expect(game.state.chain.items).toHaveLength(1);
    game.passBoth();
    expect(game.state.chain.items).toHaveLength(0);
    expect(game.state.cards[b!]).toMatchObject({ damage: 0 });
  });

  it("both Deals may hit the same 4-Might unit: 6 damage kills it", () => {
    const game = makeGame(
      { p1: { hand: [star.id] }, p2: { base: [sergeant.id, sergeant.id] } },
      defs,
    );
    const [a] = baseOf(game, "p2");
    game.play(star.id);
    game.passBoth();
    game.decide([a!]);
    game.decide([a!]);
    game.passBoth();
    expect(game.state.cards[a!]).toMatchObject({ damage: 3 });
    expect(game.state.chain.items).toHaveLength(1);
    game.passBoth();
    expect(game.state.cards[a!]).toBeUndefined();
    expect(game.state.chain.items).toHaveLength(0);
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
        { p1: { hand: [star.id] }, p2: { base: [sergeant.id, poro.id] } },
        defs,
      );
      const [a, b] = baseOf(game, "p2");
      castStar(game, a!, b!);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
