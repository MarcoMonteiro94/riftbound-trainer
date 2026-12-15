import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hashState, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  baseOf,
  def,
  defsOf,
  free,
  makeGame,
  optionsOf,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const leona = def("Leona - Radiant Dawn");
const prison = free("Rune Prison");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const rune = def("Calm Rune");
const defs = defsOf(leona, prison, sergeant, poro, rune);
const providers = DEFAULT_RULES.effectProviders;

const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);

function stunByP1(game: Game, target: string) {
  game.play(prison.id);
  if (game.state.pendingDecision) game.decide([target]);
  settle(game);
}

describe("Leona - Radiant Dawn: When you stun one or more enemy units, buff a friendly unit.", () => {
  it("is registered as a legend script", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Leona - Radiant Dawn")).toBe(true);
    expect(CARD_SCRIPTS["Leona - Radiant Dawn"]!.abilities).toHaveLength(1);
  });

  it("buffs the chosen friendly unit when its controller stuns an enemy unit", () => {
    const game = makeGame(
      {
        p1: { legend: leona.id, base: [sergeant.id, poro.id], hand: [prison.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [mine, other] = baseOf(game, "p1");
    const [enemy] = baseOf(game, "p2");
    stunByP1(game, enemy!);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([mine!, other!].sort());
    game.decide([mine!]);
    resolveAll(game);
    expect(game.state.cards[enemy!]!.stunned).toBe(true);
    expect(mightOf(game, mine!)).toBe(5);
    expect(mightOf(game, other!)).toBe(2);
  });

  it("does not trigger when it stuns a friendly unit", () => {
    const game = makeGame(
      { p1: { legend: leona.id, base: [sergeant.id], hand: [prison.id] } },
      defs,
    );
    const [friendly] = baseOf(game, "p1");
    game.play(prison.id);
    resolveAll(game);
    expect(game.state.cards[friendly!]!.stunned).toBe(true);
    expect(mightOf(game, friendly!)).toBe(4);
    expect(game.state.pendingDecision).toBeNull();
  });

  it("does nothing and does not fail when there is no friendly unit to buff", () => {
    const game = makeGame(
      { p1: { legend: leona.id, hand: [prison.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const [enemy] = baseOf(game, "p2");
    game.play(prison.id);
    resolveAll(game);
    expect(game.state.cards[enemy!]!.stunned).toBe(true);
    expect(game.state.pendingDecision).toBeNull();
  });

  it("does not trigger when the opponent stuns a unit", () => {
    const game = makeGame(
      {
        p1: { legend: leona.id, base: [sergeant.id] },
        p2: { base: [sergeant.id], hand: [prison.id] },
      },
      defs,
    );
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    const [friendly] = baseOf(game, "p1");
    const [theirs] = baseOf(game, "p2");
    game.play(prison.id);
    if (game.state.pendingDecision) game.decide([theirs!]);
    resolveAll(game);
    expect(game.state.cards[theirs!]!.stunned).toBe(true);
    expect(mightOf(game, friendly!)).toBe(4);
  });

  it("passes buildScriptMap and replays to the same state", () => {
    const run = () => {
      const game = makeGame(
        {
          p1: { legend: leona.id, base: [sergeant.id, poro.id], hand: [prison.id] },
          p2: { base: [sergeant.id] },
        },
        defs,
      );
      const [mine] = baseOf(game, "p1");
      const [enemy] = baseOf(game, "p2");
      stunByP1(game, enemy!);
      game.decide([mine!]);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
