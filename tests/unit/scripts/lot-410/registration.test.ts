import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { buildScriptMap } from "@/lib/sim/scripts";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

/** Fechamento das lacunas da DSL do lote SFD+UNL/fury+colorless lote 1 (#410). */
const LOT = ["Forge of the Fluft", "Marai Spire", "Ornn's Forge", "Fresh Beans", "Square Up"];

describe("lot #410: registry and rules support", () => {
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

  it("replays deterministically and keeps hidden hands hidden", () => {
    const square = free("Square Up");
    const sergeant = free("Vanguard Sergeant");
    const filler = free("Gust");
    const defs = defsOf(square, sergeant, filler);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [square.id, filler.id],
            base: [sergeant.id],
            mainDeck: Array<string>(6).fill(filler.id),
          },
          p2: {
            hand: [filler.id],
            base: [sergeant.id],
            mainDeck: Array<string>(6).fill(filler.id),
          },
        },
        defs,
      );
      const [target] = namedIn(game, "p1", "base", sergeant.id);
      game.edit((draft) => {
        draft.runePools.p1.energy = 4;
      });
      game.play(square.id);
      game.decide([target!]);
      if (game.state.pendingDecision?.kind === "yesNo") game.decide(false);
      resolveAll(game);
      const view = projectState(game.state, "p2");
      for (const handle of view.players.p1.hand) {
        expect(view.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
      }
      for (const real of game.state.players.p1.hand) {
        expect(view.cards[real]).toBeUndefined();
      }
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
