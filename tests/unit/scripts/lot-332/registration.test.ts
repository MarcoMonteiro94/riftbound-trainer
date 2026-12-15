import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

/** VEN/body+order+calm+mind lot 2 (#332): cards expressible in the current DSL. */
const LOT = [
  "Jayce - Hammer in Hand",
  "Legion Marauder",
  "Onslaught",
  "Platewyrm Egg",
  "Profiteer",
  "Tools of Empire",
  "Acceleration Gate",
  "Jayce - Defender of Tomorrow",
  "Decree of Unity",
  "Dragon Form",
  "Escaped Grayback",
  "Horns of the Dragon",
  "Lacerate",
  "Noxian Emissary",
  "Reluctant Leader",
  "Solari Sunhawk",
  "Soulspinner",
  "Shen - Eye of Twilight",
  "Field Musicians",
  "Hand Hammer",
  "Helm of Suppression",
];

/** Cards blocked by engine gaps (issue #430). */
const EXCLUDED = ["Ambessa - Matriarch of War", "Aurok General", "Renekton - Brute"];

describe("VEN/body+order+calm+mind lot 2 (#332): registry and rules support", () => {
  it("every script passes buildScriptMap and is registered by name", () => {
    const modules = CARD_SCRIPT_MODULES.filter((module) =>
      LOT.includes((module as { name: string }).name),
    );
    expect(modules).toHaveLength(LOT.length);
    expect(Object.keys(buildScriptMap(modules)).sort()).toEqual([...LOT].sort());
    for (const name of LOT) expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
  });

  it("rules-support marks every card of the lot Trainer-ready", () => {
    for (const name of LOT) {
      const card = findCatalogCard(name)!;
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(card), name).toBe(true);
    }
  });

  it("leaves the cards blocked by engine gaps out until the engine issue is done", () => {
    for (const name of EXCLUDED) {
      expect(hasRulesScript(name), name).toBe(false);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(false);
    }
  });

  it("replays deterministically and keeps hidden hands hidden", () => {
    const onslaught = free("Onslaught");
    const gust = free("Gust");
    const sergeant = free("Vanguard Sergeant");
    const defs = defsOf(onslaught, gust, sergeant);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [onslaught.id, gust.id],
            base: [sergeant.id],
            mainDeck: Array<string>(6).fill(gust.id),
          },
          p2: { mainDeck: Array<string>(6).fill(gust.id) },
        },
        defs,
      );
      const [unit] = namedIn(game, "p1", "base", sergeant.id);
      game.play(onslaught.id);
      if (game.state.pendingDecision !== null) game.decide([unit!]);
      resolveAll(game);
      const opponent = projectState(game.state, "p2");
      for (const handle of opponent.players.p1.hand) {
        expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
      }
      for (const real of game.state.players.p1.hand) {
        expect(opponent.cards[real]).toBeUndefined();
      }
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
