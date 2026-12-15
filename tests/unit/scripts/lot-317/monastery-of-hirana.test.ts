import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  conquerWith,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  resolveAll,
  settle,
} from "./helpers";

const monastery = free("Monastery of Hirana");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(monastery, sergeant, gust);

function conquer(buffed: "friendly" | "twoFriendly" | "enemy" | "none") {
  const game = makeGame(
    {
      p1: {
        base: [sergeant.id, sergeant.id, sergeant.id],
        mainDeck: Array<string>(6).fill(gust.id),
      },
      p2: { base: [sergeant.id], mainDeck: Array<string>(6).fill(gust.id) },
    },
    defs,
  );
  becomeField(game, 0, "Monastery of Hirana");
  const [attacker, mineA, mineB] = namedIn(game, "p1", "base", sergeant.id);
  const [theirs] = namedIn(game, "p2", "base", sergeant.id);
  if (buffed === "friendly")
    game.edit((draft) => {
      draft.cards[mineA!]!.counters = { buff: 1 };
    });
  if (buffed === "twoFriendly")
    game.edit((draft) => {
      draft.cards[mineA!]!.counters = { buff: 1 };
      draft.cards[mineB!]!.counters = { buff: 1 };
    });
  if (buffed === "enemy")
    game.edit((draft) => {
      draft.cards[theirs!]!.counters = { buff: 1 };
    });
  conquerWith(game, [attacker!]);
  settle(game);
  return { game, mineA: mineA!, mineB: mineB!, theirs: theirs! };
}

describe("Monastery of Hirana: When you conquer here, you may spend a buff to draw 1.", () => {
  it("is registered with an optional conquer trigger that spends a buff", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Monastery of Hirana")).toBe(true);
    expect(CARD_SCRIPTS["Monastery of Hirana"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", player: "you", here: true },
      optional: true,
      cost: { spendBuff: { filter: { type: "unit", controller: "friendly" } } },
      effect: { kind: "draw", amount: 1 },
    });
  });

  it("paid, spends a friendly buff and draws 1", () => {
    const { game, mineA } = conquer("friendly");
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    game.decide(true);
    resolveAll(game);
    expect(game.state.cards[mineA]!.counters).toBeUndefined();
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("asks which buffed unit to spend when several are buffed", () => {
    const { game, mineA, mineB } = conquer("twoFriendly");
    game.decide(true);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([mineA, mineB].sort());
    game.decide([mineB]);
    resolveAll(game);
    expect(game.state.cards[mineA]!.counters).toEqual({ buff: 1 });
    expect(game.state.cards[mineB]!.counters).toBeUndefined();
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("declined, keeps the buff and draws nothing", () => {
    const { game, mineA } = conquer("friendly");
    game.decide(false);
    resolveAll(game);
    expect(game.state.cards[mineA]!.counters).toEqual({ buff: 1 });
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
  });

  it("cannot spend an enemy buff: only declining is offered", () => {
    const { game, theirs } = conquer("enemy");
    expect(game.state.pendingDecision).toMatchObject({
      kind: "yesNo",
      seat: "p1",
      options: [false],
    });
    game.decide(false);
    resolveAll(game);
    expect(game.state.cards[theirs]!.counters).toEqual({ buff: 1 });
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
  });

  it("with no buff at all, only declining is offered and nothing is drawn", () => {
    const { game } = conquer("none");
    expect(game.state.pendingDecision).toMatchObject({
      kind: "yesNo",
      seat: "p1",
      options: [false],
    });
    game.decide(false);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
  });
});
