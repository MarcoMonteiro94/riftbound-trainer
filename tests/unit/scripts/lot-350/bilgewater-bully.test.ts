import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, hasKeyword, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, free, makeGame, namedIn, resolveAll } from "./helpers";

const bully = free("Bilgewater Bully");
const pit = free("Pit Rookie");
const poro = free("Daring Poro");
const defs = defsOf(bully, pit, poro);

const hasGanking = (game: ReturnType<typeof makeGame>, id: CardInstanceId) =>
  hasKeyword(game.state, game.defs, id, "ganking", DEFAULT_RULES.effectProviders);

describe("Bilgewater Bully: While I'm buffed, I have [Ganking].", () => {
  it("is registered with the conditional Ganking passive", () => {
    expect(CARD_SCRIPTS["Bilgewater Bully"]!.abilities[0]).toMatchObject({
      kind: "passive",
      condition: { kind: "source", filter: { buffed: true } },
      effects: [
        {
          affects: "self",
          op: { kind: "grantKeyword", keyword: { id: "ganking" } },
          duration: "whileSourceOnBoard",
        },
      ],
    });
  });

  it("has Ganking only while buffed, and loses it when the buff is gone", () => {
    const game = makeGame({ p1: { hand: [bully.id, pit.id] } }, defs);
    game.play(bully.id);
    resolveAll(game);
    const [onBoard] = namedIn(game, "p1", "base", bully.id);
    expect(hasGanking(game, onBoard!)).toBe(false);

    game.play(pit.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [onBoard!];
      if (decision.kind === "yesNo") return true;
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(game.state.cards[onBoard!]!.counters).toEqual({ buff: 1 });
    expect(hasGanking(game, onBoard!)).toBe(true);

    game.edit((draft) => {
      delete draft.cards[onBoard!]!.counters;
    });
    expect(hasGanking(game, onBoard!)).toBe(false);
  });

  it("does not grant Ganking to another buffed friendly unit", () => {
    const game = makeGame({ p1: { base: [bully.id, poro.id] } }, defs);
    const [bullyId] = namedIn(game, "p1", "base", bully.id);
    const [otherId] = namedIn(game, "p1", "base", poro.id);
    game.edit((draft) => {
      draft.cards[otherId!]!.counters = { buff: 1 };
    });
    expect(hasGanking(game, bullyId!)).toBe(false);
    expect(hasGanking(game, otherId!)).toBe(false);
  });
});
