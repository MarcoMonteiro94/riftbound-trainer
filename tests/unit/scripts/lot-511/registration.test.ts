import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { conditionSchema, effectOpSchema } from "@/lib/sim/scripts/schema";
import { def, defsOf, free, makeGame, namedIn, placeAt, resolveAll, setPool } from "./helpers";

/**
 * SFD+UNL+VEN/chaos+body+order+calm+colorless lote 3 (#351): lacunas do lote
 * (#511) — Arachnoid Horror e Keeper of Law.
 */
const LOT = ["Arachnoid Horror", "Keeper of Law"];

describe("lot #351 gaps: registry, rules support and DSL schemas", () => {
  it("registers both scripts and marks the cards Trainer-ready", () => {
    for (const name of LOT) {
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      const card = findCatalogCard(name)!;
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(card), name).toBe(true);
    }
  });

  it("accepts the new condition and permission fields in the schemas", () => {
    expect(
      conditionSchema.safeParse({
        kind: "battlefieldWithUnits",
        whose: "you",
        filter: { type: "unit" },
        compare: { op: "eq", value: 2 },
      }).success,
    ).toBe(true);
    expect(
      effectOpSchema.safeParse({
        kind: "permission",
        toLocation: "battlefield",
        battlefieldContains: { type: "unit", controller: "enemy", alone: true },
      }).success,
    ).toBe(true);
    expect(conditionSchema.safeParse({ kind: "battlefieldWithUnits", whose: "you" }).success).toBe(
      false,
    );
  });

  it("replays deterministically and keeps hidden hands hidden", () => {
    const keeper = def("Keeper of Law");
    const arachnoid = free("Arachnoid Horror");
    const sergeant = free("Vanguard Sergeant");
    const defs = defsOf(keeper, arachnoid, sergeant);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [keeper.id, arachnoid.id, sergeant.id],
            base: [sergeant.id, sergeant.id],
            mainDeck: Array<string>(6).fill(sergeant.id),
          },
          p2: {
            hand: [sergeant.id],
            base: [sergeant.id],
            mainDeck: Array<string>(6).fill(sergeant.id),
          },
        },
        defs,
      );
      const [mineA, mineB] = namedIn(game, "p1", "base", sergeant.id);
      placeAt(game, 0, "p1", [mineA!, mineB!]);
      setPool(game, 3, { order: 1 });
      game.play(keeper.id);
      resolveAll(game);
      game.play(arachnoid.id);
      resolveAll(game);
      const opponent = projectState(game.state, "p2");
      for (const handle of opponent.players.p1.hand) {
        expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
      }
      expect(namedIn(game, "p1", "base", keeper.id)).toHaveLength(1);
      expect(namedIn(game, "p1", "base", arachnoid.id)).toHaveLength(1);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
