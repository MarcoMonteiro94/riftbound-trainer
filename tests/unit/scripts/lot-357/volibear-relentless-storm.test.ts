import { describe, expect, it } from "vitest";
import { hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  resolveAll,
  type Game,
} from "../lot-315/helpers";

const volibear = free("Volibear - Relentless Storm");
const mighty = free("Bandle Soldier");
const poro = free("Daring Poro");
const rune = def("Calm Rune");
const defs = defsOf(volibear, mighty, poro, rune);

const legendOf = (game: Game) => namedIn(game, "p1", "legendZone", volibear.id)[0]!;
const exhaustedRunes = (game: Game) =>
  game.state.players.p1.base.filter(
    (id) => game.state.cards[id]!.defId === rune.id && game.state.cards[id]!.exhausted,
  );

describe("Volibear - Relentless Storm: When you play a Mighty unit, you may exhaust me to channel 1 rune exhausted.", () => {
  it("is registered with a triggered ability that pays exhaustSelf", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Volibear - Relentless Storm")).toBe(true);
    expect(CARD_SCRIPTS["Volibear - Relentless Storm"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      cost: { exhaustSelf: true },
      effect: { kind: "channel", amount: 1, exhausted: true },
    });
  });

  it("exhausts the legend and channels an exhausted rune when accepted", () => {
    const game = makeGame(
      {
        p1: {
          legend: volibear.id,
          hand: [mighty.id],
          runeDeck: [rune.id],
        },
      },
      defs,
    );
    game.play(mighty.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    answer(game, true);
    resolveAll(game);
    expect(game.state.cards[legendOf(game)]!.exhausted).toBe(true);
    expect(exhaustedRunes(game)).toHaveLength(1);
    expect(game.state.players.p1.runeDeck).toHaveLength(0);
  });

  it("does nothing when declined (the may is optional)", () => {
    const game = makeGame(
      { p1: { legend: volibear.id, hand: [mighty.id], runeDeck: [rune.id] } },
      defs,
    );
    game.play(mighty.id);
    answer(game, false);
    resolveAll(game);
    expect(game.state.cards[legendOf(game)]!.exhausted).toBe(false);
    expect(exhaustedRunes(game)).toHaveLength(0);
    expect(game.state.players.p1.runeDeck).toHaveLength(1);
  });

  it("does not trigger for a unit that is not Mighty", () => {
    const game = makeGame(
      { p1: { legend: volibear.id, hand: [poro.id], runeDeck: [rune.id] } },
      defs,
    );
    game.play(poro.id);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(game.state.cards[legendOf(game)]!.exhausted).toBe(false);
    expect(exhaustedRunes(game)).toHaveLength(0);
  });

  it("cannot pay when the legend is already exhausted (yes is not viable)", () => {
    const game = makeGame(
      { p1: { legend: volibear.id, hand: [mighty.id], runeDeck: [rune.id] } },
      defs,
    );
    const [legend] = namedIn(game, "p1", "legendZone", volibear.id);
    game.edit((draft) => {
      draft.cards[legend!]!.exhausted = true;
    });
    game.play(mighty.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", options: [false] });
    game.decide(false);
    resolveAll(game);
    expect(exhaustedRunes(game)).toHaveLength(0);
    expect(game.state.players.p1.runeDeck).toHaveLength(1);
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = makeGame(
        { p1: { legend: volibear.id, hand: [mighty.id], runeDeck: [rune.id] } },
        defs,
      );
      game.play(mighty.id);
      answer(game, true);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
