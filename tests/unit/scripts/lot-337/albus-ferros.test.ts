import { describe, expect, it } from "vitest";
import type { CardInstanceId } from "@/lib/sim/engine";
import { defsOf, driveWith, free, makeGame, namedIn, withBuff } from "./helpers";

const albus = free("Albus Ferros");
const poro = free("Daring Poro");
const rune = free("Fury Rune");
const defs = defsOf(albus, poro, rune);

describe("Albus Ferros: when played, spend any number of buffs and channel that many exhausted runes", () => {
  it("spends the chosen buffs and channels 1 exhausted rune per buff spent", () => {
    const game = makeGame(
      {
        p1: {
          hand: [albus.id],
          base: [poro.id, poro.id],
          mainDeck: [poro.id, poro.id, poro.id],
          runeDeck: Array<string>(5).fill(rune.id),
        },
      },
      defs,
    );
    const [a, b] = namedIn(game, "p1", "base", poro.id);
    withBuff(game, a!);
    withBuff(game, b!);
    game.play(albus.id);
    let offered: CardInstanceId[] = [];
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        offered = [...(decision.options as CardInstanceId[])].sort();
        return [a!, b!];
      }
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(offered).toEqual([a!, b!].sort());
    expect(game.state.cards[a!]!.counters).toBeUndefined();
    expect(game.state.cards[b!]!.counters).toBeUndefined();
    const channeled = namedIn(game, "p1", "base", rune.id);
    expect(channeled).toHaveLength(2);
    for (const id of channeled) expect(game.state.cards[id]!.exhausted).toBe(true);
  });

  it("may spend no buff and channels nothing", () => {
    const game = makeGame(
      { p1: { hand: [albus.id], base: [poro.id], runeDeck: [rune.id, rune.id] } },
      defs,
    );
    const [a] = namedIn(game, "p1", "base", poro.id);
    withBuff(game, a!);
    game.play(albus.id);
    let offered: readonly CardInstanceId[] = [];
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        offered = decision.options as CardInstanceId[];
        return [];
      }
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(offered).toEqual([a!]);
    expect(game.state.cards[a!]!.counters?.buff).toBe(1);
    expect(namedIn(game, "p1", "base", rune.id)).toHaveLength(0);
  });
});
