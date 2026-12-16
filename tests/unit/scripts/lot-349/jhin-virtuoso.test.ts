import { describe, expect, it } from "vitest";
import { hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  probeSpell,
  resolveAll,
  setPool,
  type Game,
} from "./helpers";

const jhin = free("Jhin - Virtuoso");
const poro = free("Daring Poro");
const rune = def("Fury Rune");
const expensive = probeSpell(
  "jhin-expensive",
  "Jhin Expensive",
  { kind: "gainXp", amount: 0 },
  {
    energyCost: 4,
  },
);
const cheap = probeSpell(
  "jhin-cheap",
  "Jhin Cheap",
  { kind: "gainXp", amount: 0 },
  {
    energyCost: 0,
  },
);
const defs = defsOf(jhin, poro, rune, expensive.def, cheap.def);

function stage(hand: string[]) {
  const game = makeGame(
    {
      p1: {
        legend: jhin.id,
        hand,
        mainDeck: Array<string>(6).fill(poro.id),
        runeDeck: Array<string>(4).fill(rune.id),
      },
    },
    defs,
    [expensive.script, cheap.script],
  );
  setPool(game, 16);
  return game;
}

function playSpell(game: Game, defId: string, accept: boolean) {
  game.play(defId);
  driveWith(game, (decision) => {
    if (decision.kind === "yesNo") return accept;
    if (decision.kind === "chooseObjects") return [decision.options[0]!];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  resolveAll(game);
}

describe("Jhin - Virtuoso: When you play a spell, if you spent [4] or more, you may banish it. Then, if there are four spells banished with me, put each in its trash, channel 4 runes, and draw 1.", () => {
  it("is registered with the optional paid-cost spell trigger and linked banished spells", () => {
    expect(CARD_SCRIPTS["Jhin - Virtuoso"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      optional: true,
      trigger: {
        event: "cardPlayed",
        player: "you",
        filter: { type: "spell", paidCost: { op: "gte", value: 4 } },
      },
    });
    expect(JSON.stringify(CARD_SCRIPTS["Jhin - Virtuoso"])).toContain("linkObjects");
  });

  it("may banish an expensive spell instead of resolving it; declining sends it to the trash", () => {
    const accepted = stage([expensive.def.id]);
    playSpell(accepted, expensive.def.id, true);
    expect(namedIn(accepted, "p1", "banishment", expensive.def.id)).toHaveLength(1);
    expect(namedIn(accepted, "p1", "trash", expensive.def.id)).toHaveLength(0);

    const declined = stage([expensive.def.id]);
    playSpell(declined, expensive.def.id, false);
    expect(namedIn(declined, "p1", "banishment", expensive.def.id)).toHaveLength(0);
    expect(namedIn(declined, "p1", "trash", expensive.def.id)).toHaveLength(1);
  });

  it("does not trigger for a spell that costs less than 4", () => {
    const game = stage([cheap.def.id]);
    playSpell(game, cheap.def.id, true);
    expect(namedIn(game, "p1", "banishment", cheap.def.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "trash", cheap.def.id)).toHaveLength(1);
  });

  it("after four banished spells, puts each in its trash, channels 4 runes and draws 1", () => {
    const game = stage(Array<string>(4).fill(expensive.def.id));
    for (let i = 0; i < 4; i++) {
      playSpell(game, expensive.def.id, true);
      if (i < 3) {
        expect(namedIn(game, "p1", "banishment", expensive.def.id)).toHaveLength(i + 1);
        expect(namedIn(game, "p1", "base", rune.id)).toHaveLength(0);
      }
    }
    expect(namedIn(game, "p1", "banishment", expensive.def.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "trash", expensive.def.id)).toHaveLength(4);
    expect(namedIn(game, "p1", "base", rune.id)).toHaveLength(4);
    for (const id of namedIn(game, "p1", "base", rune.id)) {
      expect(game.state.cards[id]!.exhausted).toBe(false);
    }
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "mainDeck", poro.id)).toHaveLength(5);
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = stage([expensive.def.id, expensive.def.id]);
      playSpell(game, expensive.def.id, true);
      playSpell(game, expensive.def.id, true);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
