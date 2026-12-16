import { describe, expect, it } from "vitest";
import { findCatalogCard } from "@/lib/sim/cards";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  dummy,
  makeGame,
  mightOf,
  namedIn,
  placeAt,
  playOut,
  rejectionOf,
  setPool,
  runCombat,
} from "./helpers";

const grim = def("Grim Resolve");
const weak = dummy("weak", 1);
const attacker = dummy("attacker", 3);
const other = dummy("other", 6);
const big = dummy("big", 9);
const defs = defsOf(grim, weak, attacker, other, big);

describe("Grim Resolve: [Action]. Give a friendly unit +3 Might this turn. When it wins a combat this turn, gain 2 XP.", () => {
  it("is registered with the printed Action and the buff plus delayed XP trigger", () => {
    const printed = toCardDefinition(findCatalogCard("Grim Resolve")!, CARD_OVERRIDES, {});
    expect(printed.keywords).toEqual([{ id: "action" }]);
    expect(CARD_SCRIPTS["Grim Resolve"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit", controller: "friendly" }, bind: "unit" },
        { kind: "giveMight", target: { bound: "unit" }, amount: 3, duration: "thisTurn" },
        {
          kind: "createDelayed",
          delayed: {
            window: { duration: "thisTurn" },
            ability: {
              kind: "triggered",
              trigger: { event: "combatEnded", filter: { in: { bound: "unit" } } },
              effect: { kind: "gainXp", amount: 2 },
            },
          },
        },
      ],
    });
  });

  it("gives +3 Might and gains 2 XP when that unit wins a combat this turn", () => {
    const game = makeGame(
      {
        p1: { hand: [grim.id], base: [attacker.id] },
        p2: { base: [weak.id] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", attacker.id);
    const [enemy] = namedIn(game, "p2", "base", weak.id);
    placeAt(game, 0, "p2", [enemy!]);
    setPool(game, 2);
    game.play(grim.id);
    playOut(game, { pick: () => [unit!] });
    expect(mightOf(game, unit!)).toBe(6);
    runCombat(game, [unit!], 0);
    expect(game.state.players.p1.xp).toBe(2);
  });

  it("gains no XP when another unit wins the combat", () => {
    const game = makeGame(
      {
        p1: { hand: [grim.id], base: [attacker.id, other.id] },
        p2: { base: [weak.id] },
      },
      defs,
    );
    const [buffed] = namedIn(game, "p1", "base", attacker.id);
    const [winner] = namedIn(game, "p1", "base", other.id);
    const [enemy] = namedIn(game, "p2", "base", weak.id);
    placeAt(game, 0, "p2", [enemy!]);
    setPool(game, 2);
    game.play(grim.id);
    playOut(game, { pick: () => [buffed!] });
    runCombat(game, [winner!], 0);
    expect(game.state.players.p1.xp ?? 0).toBe(0);
  });

  it("gains no XP when the buffed unit loses the combat", () => {
    const game = makeGame(
      {
        p1: { hand: [grim.id], base: [attacker.id] },
        p2: { base: [big.id] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", attacker.id);
    const [enemy] = namedIn(game, "p2", "base", big.id);
    placeAt(game, 0, "p2", [enemy!]);
    setPool(game, 2);
    game.play(grim.id);
    playOut(game, { pick: () => [unit!] });
    runCombat(game, [unit!], 0);
    expect(namedIn(game, "p1", "base", attacker.id)).toHaveLength(0);
    expect(game.state.players.p1.xp ?? 0).toBe(0);
  });

  it("rejects when there is no friendly unit to choose", () => {
    const game = makeGame({ p1: { hand: [grim.id] }, p2: { base: [weak.id] } }, defs);
    setPool(game, 2);
    expect(rejectionOf(() => game.play(grim.id)).code).toBe("no_legal_targets");
  });
});
