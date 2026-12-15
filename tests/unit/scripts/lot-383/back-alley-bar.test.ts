import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  type Game,
} from "../lot-317/helpers";

const bar = free("Back-Alley Bar");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(bar, sergeant, gust);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

function moveToBase(game: Game, seat: "p1" | "p2", unit: string) {
  game.apply({
    type: "standardMove",
    seat,
    unitIds: [unit as never],
    destination: { kind: "base", seat },
  });
  resolveAll(game);
}

describe("Back-Alley Bar: When a unit moves from here, give it +1 Might this turn.", () => {
  it("is registered with a fromHere unitMoved trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Back-Alley Bar")).toBe(true);
    expect(CARD_SCRIPTS["Back-Alley Bar"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "unitMoved", fromHere: true },
      effect: { kind: "giveMight", target: { bound: "it" }, amount: 1, duration: "thisTurn" },
    });
  });

  it("gives +1 Might this turn to a unit that moves from the battlefield to base", () => {
    const game = makeGame({ p1: { base: [sergeant.id] } }, defs);
    becomeField(game, 0, "Back-Alley Bar", "p1");
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    placeAt(game, 0, "p1", [unit!]);
    expect(mightOf(game, unit!)).toBe(4);
    moveToBase(game, "p1", unit!);
    expect(game.state.players.p1.base).toContain(unit);
    expect(mightOf(game, unit!)).toBe(5);
  });

  it("does not trigger on a unit that moves to here from base", () => {
    const game = makeGame({ p1: { base: [sergeant.id] } }, defs);
    becomeField(game, 0, "Back-Alley Bar", "p1");
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    resolveAll(game);
    expect(mightOf(game, unit!)).toBe(4);
  });

  it("does not trigger for a unit moving from another battlefield", () => {
    const game = makeGame({ p1: { base: [sergeant.id] } }, defs);
    becomeField(game, 0, "Back-Alley Bar", "p1");
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    placeAt(game, 1, "p1", [unit!]);
    moveToBase(game, "p1", unit!);
    expect(mightOf(game, unit!)).toBe(4);
  });

  it("gives the bonus to an enemy unit that moves from here too", () => {
    const game = makeGame({ p2: { base: [sergeant.id] } }, defs);
    becomeField(game, 0, "Back-Alley Bar", "p1");
    const [unit] = namedIn(game, "p2", "base", sergeant.id);
    game.edit((draft) => {
      draft.players.p2.base = [];
      draft.battlefields[0]!.units.push(unit!);
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    moveToBase(game, "p2", unit!);
    expect(mightOf(game, unit!)).toBe(5);
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = makeGame({ p1: { base: [sergeant.id] } }, defs);
      becomeField(game, 0, "Back-Alley Bar", "p1");
      const [unit] = namedIn(game, "p1", "base", sergeant.id);
      placeAt(game, 0, "p1", [unit!]);
      moveToBase(game, "p1", unit!);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
