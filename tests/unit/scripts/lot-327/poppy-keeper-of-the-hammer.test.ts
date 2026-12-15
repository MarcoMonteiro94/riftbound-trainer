import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const poppy = def("Poppy - Keeper of the Hammer");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(poppy, sergeant, gust);

const legendOf = (game: Game) => namedIn(game, "p1", "legendZone", poppy.id)[0]!;

describe("Poppy - Keeper of the Hammer: When you hold, gain 1 XP. Spend 3 XP, [E]: Draw 1.", () => {
  it("is registered with the hold trigger and the spend-XP activated ability", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Poppy - Keeper of the Hammer")).toBe(true);
    expect(CARD_SCRIPTS["Poppy - Keeper of the Hammer"]!.abilities).toMatchObject([
      {
        kind: "triggered",
        trigger: { event: "scored", method: "hold", player: "you" },
        effect: { kind: "gainXp", amount: 1 },
      },
      {
        kind: "activated",
        cost: { spendXp: 3, exhaustSelf: true },
        effect: { kind: "draw", amount: 1 },
      },
    ]);
  });

  it("gains 1 XP when you hold a battlefield", () => {
    const game = makeGame(
      {
        p1: { legend: poppy.id, base: [sergeant.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    placeAt(game, 0, "p1", [unit!]);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    resolveAll(game);
    expect(game.state.players.p1.xp).toBe(1);
  });

  it("spends 3 XP and exhausts the legend to draw 1", () => {
    const game = makeGame(
      {
        p1: {
          legend: poppy.id,
          mainDeck: [gust.id],
        },
      },
      defs,
    );
    const legend = legendOf(game);
    game.edit((draft) => {
      draft.players.p1.xp = 3;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: legend,
      abilityId: "spendXpDraw",
    });
    resolveAll(game);
    expect(game.state.players.p1.xp).toBe(0);
    expect(game.state.cards[legend]!.exhausted).toBe(true);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("rejects with fewer than 3 XP or while exhausted", () => {
    const game = makeGame({ p1: { legend: poppy.id } }, defs);
    const legend = legendOf(game);
    game.edit((draft) => {
      draft.players.p1.xp = 2;
    });
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: legend,
          abilityId: "spendXpDraw",
        }),
      ).code,
    ).toBe("cannot_pay_cost");

    game.edit((draft) => {
      draft.players.p1.xp = 3;
      draft.cards[legend]!.exhausted = true;
    });
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: legend,
          abilityId: "spendXpDraw",
        }),
      ).code,
    ).toBe("card_exhausted");
  });
});
