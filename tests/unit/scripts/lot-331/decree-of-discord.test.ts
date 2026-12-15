import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  decideOffers,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  rejectionOf,
  resolveAll,
} from "./helpers";

const decree = free("Decree of Discord");
const sergeant = free("Vanguard Sergeant"); // Order, Might 4
const poro = free("Daring Poro"); // Order, Might 2
const feline = free("Fretful Feline"); // Body, Might 5
const defs = defsOf(decree, sergeant, poro, feline);

function staged() {
  const game = makeGame(
    {
      p1: { hand: [decree.id] },
      p2: { base: [sergeant.id, poro.id, feline.id] },
    },
    defs,
  );
  const [heavy] = namedIn(game, "p2", "base", sergeant.id);
  const [light] = namedIn(game, "p2", "base", poro.id);
  const [body] = namedIn(game, "p2", "base", feline.id);
  placeAt(game, 0, "p2", [heavy!, light!, body!]);
  return { game, heavy: heavy!, light: light!, body: body! };
}

describe("Decree of Discord: Return any number of enemy Order units with total Might 5 or less to their owners' hands.", () => {
  it("is registered with the Order filter and total Might 5 cap", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Decree of Discord")).toBe(true);
    expect(CARD_SCRIPTS["Decree of Discord"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "unit", controller: "enemy", domain: "order" },
          count: "anyNumber",
          maxTotalMight: 5,
          bind: "units",
        },
        { kind: "returnToHand", target: { bound: "units" } },
      ],
    });
  });

  it("returns any number of enemy Order units whose total Might is 5 or less", () => {
    const { game, heavy, light, body } = staged();
    game.play(decree.id);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      params: { min: 0, max: 2, totalMight: { max: 5, mights: [4, 2] } },
    });
    expect([...optionsOf(game)].sort()).toEqual([heavy, light].sort());
    expect(optionsOf(game)).not.toContain(body);
    answer(game, [light]);
    resolveAll(game);
    expect(namedIn(game, "p2", "hand", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "hand", sergeant.id)).toHaveLength(0);
    expect(namedIn(game, "p2", "hand", feline.id)).toHaveLength(0);
  });

  it("rejects a choice over 5 total Might, and choosing zero returns nothing", () => {
    const over = staged();
    over.game.play(decree.id);
    expect(rejectionOf(() => over.game.decide([over.heavy, over.light])).code).toBe(
      "invalid_intent",
    );
    const offered = decideOffers(over.game.state, over.game.defs).map((intent) => intent.answer);
    expect(offered).toContainEqual([]);
    expect(offered).not.toContainEqual([over.heavy, over.light]);

    const none = staged();
    none.game.play(decree.id);
    answer(none.game, []);
    resolveAll(none.game);
    expect(namedIn(none.game, "p2", "hand", poro.id)).toHaveLength(0);
    expect(namedIn(none.game, "p2", "hand", sergeant.id)).toHaveLength(0);
  });
});
