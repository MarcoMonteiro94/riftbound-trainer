import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, type CardInstanceId } from "@/lib/sim/engine";
import { defsOf, driveWith, free, makeGame, namedIn, withBuff } from "./helpers";

const overt = free("Overt Operation");
const poro = free("Daring Poro");
const defs = defsOf(overt, poro);
const providers = DEFAULT_RULES.effectProviders;

describe("Overt Operation: spend buffs to ready units, then buff all friendly units", () => {
  it("may spend any number of buffs to ready those units, then buffs every friendly unit", () => {
    const game = makeGame({ p1: { hand: [overt.id], base: [poro.id, poro.id, poro.id] } }, defs);
    const [a, b, c] = namedIn(game, "p1", "base", poro.id);
    withBuff(game, a!);
    withBuff(game, b!);
    game.edit((draft) => {
      draft.cards[a!]!.exhausted = true;
      draft.cards[b!]!.exhausted = true;
      draft.cards[c!]!.exhausted = true;
    });
    game.play(overt.id);
    let offered: CardInstanceId[] = [];
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        offered = [...(decision.options as CardInstanceId[])].sort();
        return [a!];
      }
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(offered).toEqual([a!, b!].sort());
    expect(game.state.cards[a!]!.exhausted).toBe(false);
    expect(game.state.cards[b!]!.exhausted).toBe(true);
    expect(game.state.cards[c!]!.exhausted).toBe(true);
    expect(game.state.cards[a!]!.counters?.buff).toBe(1);
    expect(game.state.cards[b!]!.counters?.buff).toBe(1);
    expect(game.state.cards[c!]!.counters?.buff).toBe(1);
    expect(getMight(game.state, game.defs, c!, providers)).toBe(3);
  });

  it("can spend no buff and still buffs all friendly units", () => {
    const game = makeGame({ p1: { hand: [overt.id], base: [poro.id] } }, defs);
    const [a] = namedIn(game, "p1", "base", poro.id);
    game.play(overt.id);
    let offered: readonly CardInstanceId[] = [];
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        offered = decision.options as CardInstanceId[];
        return [];
      }
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(offered).toEqual([]);
    expect(game.state.cards[a!]!.counters?.buff).toBe(1);
  });

  it("spending a buff triggers effects that care about spending (Fae Dragon)", () => {
    const fae = free("Fae Dragon");
    const game = makeGame(
      {
        p1: { hand: [overt.id], base: [poro.id, poro.id, fae.id], mainDeck: [poro.id] },
      },
      defsOf(overt, poro, fae),
    );
    const [a] = namedIn(game, "p1", "base", poro.id);
    withBuff(game, a!);
    game.play(overt.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [a!];
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "base", "token:Gold")).toHaveLength(1);
  });

  it("works with no friendly units", () => {
    const game = makeGame({ p1: { hand: [overt.id] } }, defs);
    game.play(overt.id);
    driveWith(game, (decision) => {
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "trash", overt.id)).toHaveLength(1);
  });
});
