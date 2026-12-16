import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { def, defsOf, makeGame, namedIn, resolveAll, setPool } from "./helpers";

/**
 * Lacunas da DSL do lote #339 (#481): Decree of Insight, Heisho, Shell of the
 * World, Kayle - Justified, Mageseeker Investigator, Riven - Shattered,
 * Temporal Breach e Spiderling.
 */
const LOT = [
  "Decree of Insight",
  "Heisho, Shell of the World",
  "Kayle - Justified",
  "Mageseeker Investigator",
  "Riven - Shattered",
  "Temporal Breach",
  "Spiderling",
];

describe("lot #481: registry and rules support", () => {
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

  it("replays deterministically", () => {
    const breach = def("Temporal Breach");
    const poro = def("Daring Poro");
    const defs = defsOf(breach, poro);
    const run = () => {
      const game = makeGame(
        {
          p1: { hand: [breach.id] },
          p2: { base: [poro.id], mainDeck: Array<string>(4).fill(poro.id) },
        },
        defs,
      );
      setPool(game, 2, { mind: 1 });
      game.play(breach.id);
      resolveAll(game);
      expect(namedIn(game, "p2", "base", poro.id)).toHaveLength(1);
      expect(namedIn(game, "p1", "trash", breach.id)).toHaveLength(1);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });

  it("keeps the opponent's hand hidden in the projection after Temporal Breach", () => {
    const breach = def("Temporal Breach");
    const poro = def("Daring Poro");
    const defs = defsOf(breach, poro);
    const game = makeGame(
      {
        p1: { hand: [breach.id, poro.id] },
        p2: { hand: [poro.id], base: [poro.id], mainDeck: [poro.id] },
      },
      defs,
    );
    setPool(game, 2, { mind: 1 });
    game.play(breach.id);
    resolveAll(game);
    const opponent = projectState(game.state, "p2");
    for (const handle of opponent.players.p1.hand) {
      expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
    }
    expect(opponent.cards[game.state.players.p1.hand[0]!]).toBeUndefined();
  });
});
