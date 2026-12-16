import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, hasKeyword } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  probeSpell,
  resolveAll,
  type Game,
} from "./helpers";

const soul = free("Raging Soul");
const poro = free("Daring Poro");
const discardOne = probeSpell("discard-one", "Discard One", { kind: "discard", amount: 1 });
const discardTwo = probeSpell("discard-two", "Discard Two", { kind: "discard", amount: 2 });
const defs = defsOf(soul, poro, discardOne.def, discardTwo.def);
const providers = DEFAULT_RULES.effectProviders;
const has = (game: Game, id: string, keyword: "assault" | "ganking") =>
  hasKeyword(game.state, game.defs, id as never, keyword, providers);

describe("Raging Soul: If you've discarded a card this turn, I have [Assault] and [Ganking].", () => {
  it("is registered with the discard turn-counter condition", () => {
    expect(CARD_SCRIPTS["Raging Soul"]!.abilities[0]).toMatchObject({
      kind: "passive",
      condition: {
        kind: "turnCounter",
        event: "discarded",
        whose: "you",
        compare: { op: "gte", value: 1 },
      },
    });
  });

  it("has neither keyword before a discard", () => {
    const game = makeGame({ p1: { base: [soul.id] } }, defs, [discardOne.script]);
    const [id] = namedIn(game, "p1", "base", soul.id);
    expect(has(game, id!, "assault")).toBe(false);
    expect(has(game, id!, "ganking")).toBe(false);
  });

  it("gives [Assault] and [Ganking] after discarding one card and still for two", () => {
    const game = makeGame(
      {
        p1: { base: [soul.id], hand: [discardOne.def.id, poro.id, poro.id] },
      },
      defs,
      [discardOne.script],
    );
    const [id] = namedIn(game, "p1", "base", soul.id);
    game.play(discardOne.def.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [decision.options[0]!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.cards[id!]).toBeDefined();
    expect(has(game, id!, "assault")).toBe(true);
    expect(has(game, id!, "ganking")).toBe(true);
  });

  it("stays true after discarding two cards (at least one, not exactly one)", () => {
    const game = makeGame(
      {
        p1: { base: [soul.id], hand: [discardTwo.def.id, poro.id, poro.id] },
      },
      defs,
      [discardTwo.script],
    );
    const [id] = namedIn(game, "p1", "base", soul.id);
    game.play(discardTwo.def.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        return (decision.options as readonly string[]).slice(0, 2);
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    resolveAll(game);
    expect(game.state.turnCounters.discarded.p1).toBe(2);
    expect(has(game, id!, "assault")).toBe(true);
    expect(has(game, id!, "ganking")).toBe(true);
  });

  it("has no keywords when the opponent discarded instead", () => {
    const game = makeGame(
      {
        p1: { base: [soul.id] },
        p2: { hand: [discardOne.def.id, poro.id] },
      },
      defs,
      [discardOne.script],
    );
    const [id] = namedIn(game, "p1", "base", soul.id);
    // Staged discard by p2 without changing whose turn it is.
    game.edit((draft) => {
      draft.players.p2.hand = [];
      draft.turnCounters.discarded.p2 = 1;
    });
    expect(has(game, id!, "assault")).toBe(false);
    expect(has(game, id!, "ganking")).toBe(false);
  });
});
