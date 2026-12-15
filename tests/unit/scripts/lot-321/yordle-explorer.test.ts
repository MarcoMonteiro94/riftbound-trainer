import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const explorer = free("Yordle Explorer");
const punch = def("Punch First");
const hunt = free("On the Hunt");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const drakehound = def("Eager Drakehound");
const defs = defsOf(explorer, punch, hunt, sergeant, gust, drakehound);

function stagedP1() {
  return makeGame(
    {
      p1: {
        base: [explorer.id, sergeant.id],
        hand: [punch.id],
        mainDeck: Array<string>(6).fill(gust.id),
      },
      p2: { mainDeck: Array<string>(6).fill(gust.id) },
    },
    defs,
  );
}

describe("Yordle Explorer: When you play a card with Power cost [rainbow][rainbow] or more, draw 1.", () => {
  it("is registered with the power-cost trigger for your plays", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Yordle Explorer")).toBe(true);
    expect(CARD_SCRIPTS["Yordle Explorer"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        player: "you",
        filter: { powerCost: { op: "gte", value: 2 } },
      },
      effect: { kind: "draw", amount: 1 },
    });
  });

  it("draws 1 when you play a card with Power cost 2 or more", () => {
    const game = stagedP1();
    const [target] = namedIn(game, "p1", "base", sergeant.id);
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.body = 2;
    });
    game.play(punch.id);
    game.decide([target!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(game.state.players.p1.mainDeck).toHaveLength(5);
  });

  it("does not draw for a card with Power cost 0", () => {
    const game = makeGame(
      {
        p1: {
          base: [explorer.id],
          hand: [hunt.id],
          mainDeck: Array<string>(6).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    game.play(hunt.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
    expect(game.state.players.p1.mainDeck).toHaveLength(6);
  });

  it("does not draw for a card with Power cost 1", () => {
    const game = makeGame(
      {
        p1: {
          base: [explorer.id],
          hand: [drakehound.id],
          mainDeck: Array<string>(6).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    game.edit((draft) => {
      draft.runePools.p1.energy = 3;
      draft.runePools.p1.power.fury = 1;
    });
    game.play(drakehound.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
    expect(game.state.players.p1.mainDeck).toHaveLength(6);
  });

  it("does not trigger when the opponent plays a card with Power cost 2 or more", () => {
    const game = makeGame(
      {
        p1: { base: [explorer.id], mainDeck: Array<string>(6).fill(gust.id) },
        p2: {
          base: [sergeant.id],
          hand: [punch.id],
          mainDeck: Array<string>(6).fill(gust.id),
        },
      },
      defs,
    );
    const [target] = namedIn(game, "p2", "base", sergeant.id);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
      draft.runePools.p2.energy = 1;
      draft.runePools.p2.power.body = 2;
    });
    game.play(punch.id, { seat: "p2" });
    game.decide([target!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
    expect(game.state.players.p1.mainDeck).toHaveLength(6);
  });
});
