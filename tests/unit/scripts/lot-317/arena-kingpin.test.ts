import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const kingpin = free("Arena Kingpin");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(kingpin, sergeant);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

function staged() {
  const game = makeGame(
    { p1: { hand: [kingpin.id], base: [sergeant.id] }, p2: { base: [sergeant.id] } },
    defs,
  );
  const [enemy] = namedIn(game, "p2", "base", sergeant.id);
  game.play(kingpin.id);
  const [unit] = namedIn(game, "p1", "base", kingpin.id);
  return { game, kingpinId: unit!, enemy: enemy! };
}

describe("Arena Kingpin: I enter ready. Exhaust: Give a unit +3 Might this turn.", () => {
  it("is registered with enter-ready and the activated ability", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Arena Kingpin")).toBe(true);
    expect(CARD_SCRIPTS["Arena Kingpin"]!.abilities[0]).toMatchObject({
      kind: "replacement",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    });
  });

  it("enters ready", () => {
    const { game, kingpinId } = staged();
    expect(game.state.cards[kingpinId]!.exhausted).toBe(false);
  });

  it("gives any chosen unit +3 Might this turn, exhausting itself", () => {
    const { game, kingpinId, enemy } = staged();
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: kingpinId,
      abilityId: "exhaustGiveMight",
    });
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual(
      [kingpinId, enemy, ...namedIn(game, "p1", "base", sergeant.id)].sort(),
    );
    game.decide([enemy]);
    resolveAll(game);
    expect(game.state.cards[kingpinId]!.exhausted).toBe(true);
    expect(mightOf(game, enemy)).toBe(7);
    game.apply({ type: "endTurn", seat: "p1" });
    expect(mightOf(game, enemy)).toBe(4);
  });

  it("cannot activate while exhausted", () => {
    const { game, kingpinId } = staged();
    game.edit((draft) => {
      draft.cards[kingpinId]!.exhausted = true;
    });
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: kingpinId,
          abilityId: "exhaustGiveMight",
        }),
      ).code,
    ).toBe("card_exhausted");
  });
});
