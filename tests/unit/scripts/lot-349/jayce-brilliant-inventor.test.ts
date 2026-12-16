import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  driveWith,
  free,
  gearDef,
  makeGame,
  namedIn,
  resolveAll,
  setExhausted,
  unitDef,
  type Game,
} from "./helpers";

const jayce = free("Jayce - Brilliant Inventor");
const poro = free("Daring Poro");
const ally = unitDef("jayce-ally", 1);
const gear = gearDef("jayce-gear");
const defs = defsOf(jayce, poro, ally, gear);

function stage(onBoard: boolean) {
  const game = makeGame(
    {
      p1: onBoard
        ? { base: [jayce.id, poro.id, ally.id], hand: [gear.id, gear.id] }
        : { base: [poro.id, ally.id], hand: [jayce.id] },
    },
    defs,
  );
  const [poroId] = namedIn(game, "p1", "base", poro.id);
  const [allyId] = namedIn(game, "p1", "base", ally.id);
  setExhausted(game, poroId!, true);
  setExhausted(game, allyId!, true);
  return { game, poroId: poroId!, allyId: allyId! };
}

function drive(game: Game, accept: boolean, picked: () => string) {
  const seen: { decisions: string[]; options: string[][] } = { decisions: [], options: [] };
  driveWith(game, (decision) => {
    seen.decisions.push(decision.kind);
    if (decision.kind === "yesNo") return accept;
    if (decision.kind === "chooseObjects") {
      seen.options.push([...(decision.options as readonly string[])]);
      return [picked()];
    }
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return seen;
}

describe("Jayce - Brilliant Inventor: When you play me or the first time you play a non-token gear each turn, you may ready something besides me that's exhausted.", () => {
  it("is registered with the on-play and first-gear optional triggers", () => {
    expect(CARD_SCRIPTS["Jayce - Brilliant Inventor"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      optional: true,
      trigger: { event: "cardPlayed", filter: { self: true } },
    });
    expect(CARD_SCRIPTS["Jayce - Brilliant Inventor"]!.abilities[1]).toMatchObject({
      kind: "triggered",
      optional: true,
      trigger: {
        event: "cardPlayed",
        player: "you",
        filter: { type: "gear", token: false },
        first: true,
      },
    });
  });

  it("on play, may ready another exhausted object but not itself; declining leaves it exhausted", () => {
    for (const accept of [true, false]) {
      const { game, poroId, allyId } = stage(false);
      game.play(jayce.id);
      const seen = drive(game, accept, () => poroId);
      resolveAll(game);
      expect(seen.decisions).toContain("yesNo");
      if (accept) {
        expect(seen.options[0]).toContain(poroId);
        expect(seen.options[0]).toContain(allyId);
        expect(seen.options[0]).not.toContain(namedIn(game, "p1", "base", jayce.id)[0]);
      }
      expect(game.state.cards[poroId]!.exhausted).toBe(!accept);
      expect(game.state.cards[allyId]!.exhausted).toBe(true);
      expect(game.state.cards[namedIn(game, "p1", "base", jayce.id)[0]!]!.exhausted).toBe(true);
    }
  });

  it("triggers on the first non-token gear you play each turn, not the second", () => {
    const { game, poroId, allyId } = stage(true);
    const [jayceId] = namedIn(game, "p1", "base", jayce.id);
    setExhausted(game, jayceId!, true);
    game.play(gear.id);
    const first = drive(game, true, () => poroId);
    resolveAll(game);
    expect(first.decisions).toContain("yesNo");
    expect(first.options[0]).toContain(poroId);
    expect(first.options[0]).toContain(allyId);
    expect(first.options[0]).not.toContain(jayceId);
    expect(game.state.cards[poroId]!.exhausted).toBe(false);

    setExhausted(game, poroId, true);
    game.play(gear.id);
    const second = drive(game, true, () => poroId);
    resolveAll(game);
    expect(second.decisions).not.toContain("yesNo");
    expect(game.state.cards[poroId]!.exhausted).toBe(true);
  });
});
