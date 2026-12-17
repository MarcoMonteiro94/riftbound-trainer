import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, prospectiveCost } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  def,
  defsOf,
  drive,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  settle,
} from "./helpers";

const helia = free("Vaults of Helia");
const poro = def("Daring Poro");
const gust = free("Gust");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(helia, poro, gust, sergeant);

function hold() {
  const game = makeGame(
    {
      p1: {
        base: [sergeant.id],
        hand: [poro.id, poro.id],
        mainDeck: Array<string>(6).fill(gust.id),
      },
      p2: { mainDeck: Array<string>(6).fill(gust.id) },
    },
    defs,
  );
  becomeField(game, 0, "Vaults of Helia", "p1");
  const [mine] = namedIn(game, "p1", "base", sergeant.id);
  placeAt(game, 0, "p1", [mine!]);
  game.apply({ type: "endTurn", seat: "p1" });
  settle(game);
  game.apply({ type: "endTurn", seat: "p2" });
  drive(game, {});
  return game;
}

describe("Vaults of Helia: When you hold here, your non-token units cost :rb_energy_1: more to play this turn.", () => {
  it("is registered with the hold trigger and the Delayed Passive cost increase", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Vaults of Helia")).toBe(true);
    expect(CARD_SCRIPTS["Vaults of Helia"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "hold", player: "you", here: true },
      effect: {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn" },
          ability: {
            kind: "passive",
            effects: [
              {
                affects: { type: "unit", controller: "friendly", token: false, zone: "chain" },
                op: { kind: "modifyCost", increase: { energy: 1 } },
              },
            ],
          },
        },
      },
    });
  });

  it("prices a hand unit with the increase, so legal payments cover the full cost", () => {
    const game = hold();
    const inHand = game.state.players.p1.hand.find(
      (id) => game.state.cards[id]!.defId === poro.id,
    )!;
    const printed = game.defs[poro.id]!.energyCost;
    expect(
      prospectiveCost(game.state, "p1", inHand, game.defs[poro.id]!, game.defs, DEFAULT_RULES)
        ?.energy,
    ).toBe(printed + 1);
  });

  it("makes your non-token units cost 1 more to play this turn, and only this turn", () => {
    const game = hold();
    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
    });
    expect(rejectionOf(() => game.play(poro.id)).code).toBe("cannot_pay_cost");
    game.edit((draft) => {
      draft.runePools.p1.energy = 3;
    });
    game.play(poro.id);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(namedIn(game, "p1", "base", poro.id)).toHaveLength(1);

    game.edit((draft) => {
      const unit = draft.battlefields[0]!.units.pop();
      if (unit !== undefined) draft.players.p1.base.push(unit);
    });
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    drive(game, {});
    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
    });
    game.play(poro.id);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
  });
});
