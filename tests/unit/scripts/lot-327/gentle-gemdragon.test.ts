import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  bodyRune,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  resolveAll,
  settle,
} from "./helpers";

const dragon = free("Gentle Gemdragon");
const otherDragon = free("Direwing");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(dragon, otherDragon, sergeant, bodyRune);

describe("Gentle Gemdragon: When you play me or another Dragon, ready up to 2 runes.", () => {
  it("is registered with the self play trigger and the another-Dragon play trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Gentle Gemdragon")).toBe(true);
    expect(CARD_SCRIPTS["Gentle Gemdragon"]!.abilities).toHaveLength(2);
    expect(CARD_SCRIPTS["Gentle Gemdragon"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "rune", controller: "friendly", exhausted: true },
            count: { upTo: 2 },
            bind: "runes",
          },
          { kind: "ready", target: { bound: "runes" } },
        ],
      },
    });
    expect(CARD_SCRIPTS["Gentle Gemdragon"]!.abilities[1]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { type: "unit", tags: ["Dragon"], self: false },
        player: "you",
      },
    });
  });

  it("readies up to 2 exhausted runes when it is played", () => {
    const game = makeGame(
      {
        p1: {
          hand: [dragon.id],
          exhaustedRunes: [bodyRune.id, bodyRune.id, bodyRune.id],
        },
      },
      defs,
    );
    const runes = namedIn(game, "p1", "base", bodyRune.id);
    game.play(dragon.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect(optionsOf(game)).toEqual(expect.arrayContaining(runes));
    expect(game.state.pendingDecision!.params).toMatchObject({ min: 0, max: 2 });
    game.decide([runes[0]!, runes[1]!]);
    resolveAll(game);
    expect(game.state.cards[runes[0]!]!.exhausted).toBe(false);
    expect(game.state.cards[runes[1]!]!.exhausted).toBe(false);
    expect(game.state.cards[runes[2]!]!.exhausted).toBe(true);
  });

  it("also triggers when you play another Dragon, not on a non-Dragon", () => {
    const another = makeGame(
      {
        p1: {
          base: [dragon.id],
          hand: [otherDragon.id],
          exhaustedRunes: [bodyRune.id, bodyRune.id],
        },
      },
      defs,
    );
    another.play(otherDragon.id);
    settle(another);
    expect(another.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    another.decide([]);
    resolveAll(another);
    expect(
      namedIn(another, "p1", "base", bodyRune.id).every((id) => another.state.cards[id]!.exhausted),
    ).toBe(true);

    const nonDragon = makeGame(
      {
        p1: {
          base: [dragon.id],
          hand: [sergeant.id],
          exhaustedRunes: [bodyRune.id],
        },
      },
      defs,
    );
    nonDragon.play(sergeant.id);
    settle(nonDragon);
    expect(nonDragon.state.pendingDecision).toBeNull();
    resolveAll(nonDragon);
    expect(
      namedIn(nonDragon, "p1", "base", bodyRune.id).every(
        (id) => nonDragon.state.cards[id]!.exhausted,
      ),
    ).toBe(true);
  });

  it("does not trigger when the opponent plays a Dragon", () => {
    const game = makeGame(
      {
        p1: { base: [dragon.id], exhaustedRunes: [bodyRune.id] },
        p2: { hand: [otherDragon.id] },
      },
      defs,
    );
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    game.play(otherDragon.id, { seat: "p2" });
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(
      namedIn(game, "p1", "base", bodyRune.id).every((id) => game.state.cards[id]!.exhausted),
    ).toBe(true);
  });
});
