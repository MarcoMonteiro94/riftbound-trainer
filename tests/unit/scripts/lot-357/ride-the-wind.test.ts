import { describe, expect, it } from "vitest";
import { hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  settle,
  toBattlefield,
  type Game,
} from "../lot-315/helpers";

const ride = free("Ride The Wind");
const poro = free("Daring Poro");
const defs = defsOf(ride, poro);

const bfCard = (game: Game, index: number) => game.state.battlefields[index]!.card;

describe("Ride The Wind: [Action] Move a friendly unit and ready it.", () => {
  it("is registered as an Action spell whose controller chooses the destination", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Ride The Wind")).toBe(true);
    expect(def("Ride The Wind").keywords?.map(({ id }) => id)).toContain("action");
    expect(CARD_SCRIPTS["Ride The Wind"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [{ kind: "choose" }, { kind: "move", to: "chosen" }, { kind: "ready" }],
    });
  });

  it("moves a friendly unit from Base to the chosen battlefield and readies it", () => {
    const game = makeGame({ p1: { base: [poro.id], hand: [ride.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", poro.id);
    game.edit((draft) => {
      draft.cards[unit!]!.exhausted = true;
    });
    game.play(ride.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseLocation", seat: "p1" });
    expect([...game.state.pendingDecision!.options].sort()).toEqual(
      [bfCard(game, 0), bfCard(game, 1)].sort(),
    );
    game.decide(bfCard(game, 0));
    resolveAll(game);
    expect(game.state.battlefields[0]!.units).toEqual([unit!]);
    expect(game.state.cards[unit!]!.exhausted).toBe(false);
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(0);
  });

  it("moves a friendly unit from a battlefield to its Base, not offering its current location", () => {
    const game = makeGame({ p1: { base: [poro.id], hand: [ride.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", poro.id);
    toBattlefield(game, unit!, 0);
    game.edit((draft) => {
      draft.cards[unit!]!.exhausted = true;
    });
    game.play(ride.id);
    settle(game);
    const options = game.state.pendingDecision!.options as readonly string[];
    expect([...options].sort()).toEqual(["base", bfCard(game, 1)].sort());
    expect(options).not.toContain(bfCard(game, 0));
    game.decide("base");
    resolveAll(game);
    expect(game.state.players.p1.base).toContain(unit!);
    expect(game.state.battlefields[0]!.units).toHaveLength(0);
    expect(game.state.cards[unit!]!.exhausted).toBe(false);
  });

  it("does not target enemy units and rejects the play when no friendly unit exists", () => {
    const game = makeGame({ p1: { hand: [ride.id] }, p2: { base: [poro.id] } }, defs);
    expect(rejectionOf(() => game.play(ride.id)).code).toBe("no_legal_targets");
  });

  it("rejects an illegal destination answer", () => {
    const game = makeGame({ p1: { base: [poro.id], hand: [ride.id] } }, defs);
    game.play(ride.id);
    settle(game);
    expect(rejectionOf(() => game.decide("nope")).code).toBe("invalid_intent");
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = makeGame({ p1: { base: [poro.id], hand: [ride.id] } }, defs);
      game.play(ride.id);
      settle(game);
      game.decide(bfCard(game, 1));
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
