import { describe, expect, it } from "vitest";
import { hashState, type CardDefinition } from "@/lib/sim/engine";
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
  toTrash,
  type Game,
} from "./helpers";

const star = free("Falling Star");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const giant: CardDefinition = {
  id: "test-giant",
  name: "test-giant",
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 20,
  tags: [],
};
const defs = defsOf(star, sergeant, poro, giant);

/** Plays Falling Star choosing `first` and then `second` while the spell is played. */
function castStar(game: Game, first: string, second: string) {
  game.play(star.id);
  expect([...optionsOf(game)].sort()).toEqual(expect.arrayContaining([first, second]));
  game.decide([first]);
  expect([...optionsOf(game)].sort()).toEqual(expect.arrayContaining([first, second]));
  game.decide([second]);
  expect(game.state.chain.items).toHaveLength(1);
}

describe("Falling Star: Deal 3 to a unit. Deal 3 to a unit. (errata oficial)", () => {
  it("is registered and has no [Action] or [Reaction]", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Falling Star")).toBe(true);
    expect(star.keywords ?? []).toEqual([]);
  });

  it("rejects the play with no unit on the board", () => {
    const game = makeGame({ p1: { hand: [star.id] } }, defs);
    expect(rejectionOf(() => game.play(star.id)).code).toBe("no_legal_targets");
  });

  it("chooses both targets while playing and allows the same unit twice: 3 + 3 damage", () => {
    const game = makeGame({ p1: { hand: [star.id] }, p2: { base: [giant.id, giant.id] } }, defs);
    const [a, b] = baseOf(game, "p2");
    castStar(game, a!, a!);
    expect(game.state.cards[a!]).toMatchObject({ damage: 0 });
    expect(game.state.cards[b!]).toMatchObject({ damage: 0 });
    game.passBoth();
    expect(game.state.cards[a!]).toMatchObject({ damage: 6 });
    expect(game.state.cards[b!]).toMatchObject({ damage: 0 });
    expect(game.state.chain.items).toHaveLength(0);
  });

  it("deals 3 to each of two different units in one chain item", () => {
    const game = makeGame({ p1: { hand: [star.id] }, p2: { base: [giant.id, giant.id] } }, defs);
    const [a, b] = baseOf(game, "p2");
    castStar(game, a!, b!);
    expect(game.state.chain.items).toHaveLength(1);
    game.passBoth();
    expect(game.state.cards[a!]).toMatchObject({ damage: 3 });
    expect(game.state.cards[b!]).toMatchObject({ damage: 3 });
    expect(game.state.chain.items).toHaveLength(0);
  });

  it("skips only the line whose target left before resolution", () => {
    const game = makeGame({ p1: { hand: [star.id] }, p2: { base: [giant.id, giant.id] } }, defs);
    const [a, b] = baseOf(game, "p2");
    castStar(game, a!, b!);
    toTrash(game, a!, "p2");
    game.passBoth();
    expect(game.state.cards[a!]).toBeUndefined();
    expect(game.state.cards[b!]).toMatchObject({ damage: 3 });
    expect(game.state.chain.items).toHaveLength(0);
  });

  it("both Deals may hit the same 4-Might unit: 6 damage kills it at cleanup", () => {
    const game = makeGame({ p1: { hand: [star.id] }, p2: { base: [sergeant.id, giant.id] } }, defs);
    const [sarge] = baseOf(game, "p2").filter((id) => game.state.cards[id]!.defId === sergeant.id);
    castStar(game, sarge!, sarge!);
    game.passBoth();
    expect(game.state.cards[sarge!]).toBeUndefined();
    expect(
      game.state.players.p2.trash.filter((id) => game.state.cards[id]?.defId === sergeant.id),
    ).toHaveLength(1);
  });

  it("can hit a friendly unit at a battlefield too", () => {
    const game = makeGame(
      { p1: { hand: [star.id], base: [sergeant.id] }, p2: { base: [giant.id] } },
      defs,
    );
    const [mine] = baseOf(game, "p1");
    const [enemy] = baseOf(game, "p2");
    toBattlefield(game, mine!, 0);
    castStar(game, mine!, enemy!);
    game.passBoth();
    expect(game.state.cards[mine!]).toMatchObject({ damage: 3 });
    expect(game.state.cards[enemy!]).toMatchObject({ damage: 3 });
    expect(game.state.battlefields[0]!.units).toContain(mine);
  });

  it("has no timing keyword: not in the opponent's turn", () => {
    const game = makeGame({ p1: { hand: [star.id] }, p2: { base: [giant.id] } }, defs);
    opponentsTurn(game);
    expect(rejectionOf(() => game.play(star.id)).code).toBe("invalid_timing");
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = makeGame({ p1: { hand: [star.id] }, p2: { base: [giant.id, giant.id] } }, defs);
      const [a, b] = baseOf(game, "p2");
      castStar(game, a!, b!);
      game.passBoth();
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
