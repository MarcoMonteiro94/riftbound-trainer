import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { becomeField, defsOf, drive, free, makeGame, namedIn, placeAt, settle } from "./helpers";

const promoter = free("Enthusiastic Promoter");
const poro = free("Daring Poro");
const gust = free("Gust");
const field = free("Vanguard Sergeant");
const defs = defsOf(promoter, poro, gust, field);

describe("Enthusiastic Promoter: [Backline]. When I hold, [Buff] all units here.", () => {
  it("is registered with Backline and the hold buff trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Enthusiastic Promoter")).toBe(true);
    expect(CARD_SCRIPTS["Enthusiastic Promoter"]!.keywords).toEqual([{ id: "backline" }]);
    expect(CARD_SCRIPTS["Enthusiastic Promoter"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: { kind: "buff", target: { type: "unit", location: "here" } },
    });
  });

  it("buffs every unit at its battlefield when it holds, and none elsewhere", () => {
    const game = makeGame(
      {
        p1: {
          base: [promoter.id, poro.id, poro.id],
          mainDeck: Array<string>(6).fill(gust.id),
        },
        p2: {
          base: [poro.id, poro.id],
          mainDeck: Array<string>(6).fill(gust.id),
        },
      },
      defs,
    );
    const [promoterId] = namedIn(game, "p1", "base", promoter.id);
    const [friendlyHere, friendlyBase] = namedIn(game, "p1", "base", poro.id);
    const [enemyHere, enemyBase] = namedIn(game, "p2", "base", poro.id);
    becomeField(game, 0, "Vanguard Sergeant", "p1");
    placeAt(game, 0, "p2", [enemyHere!]);
    placeAt(game, 0, "p1", [promoterId!, friendlyHere!]);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    drive(game);
    for (const id of [promoterId!, friendlyHere!, enemyHere!]) {
      expect(game.state.cards[id]!.counters?.buff).toBe(1);
    }
    expect(game.state.cards[friendlyBase!]!.counters).toBeUndefined();
    expect(game.state.cards[enemyBase!]!.counters).toBeUndefined();
  });
});
