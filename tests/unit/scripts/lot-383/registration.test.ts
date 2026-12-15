import { describe, expect, it } from "vitest";
import { findCatalogCard, hasRulesScript, cardRulesSupport } from "@/lib/sim/cards";
import { hashState, projectState, HIDDEN_DEF_ID } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { defsOf, free, makeGame, resolveAll } from "../lot-317/helpers";

const LOT = ["Back-Alley Bar", "Harpoon Squad", "Reckoner's Arena", "The Dreaming Tree"];

describe("cards #383: registry, rules support and deterministic replay", () => {
  it("registers every script by its canonical name and passes buildScriptMap", () => {
    const modules = CARD_SCRIPT_MODULES.filter((module) =>
      LOT.includes((module as { name: string }).name),
    );
    expect(modules).toHaveLength(LOT.length);
    expect(Object.keys(buildScriptMap(modules)).sort()).toEqual([...LOT].sort());
    for (const name of LOT) {
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      expect(findCatalogCard(name), name).toBeDefined();
    }
  });

  it("marks every card Trainer-ready in rules-support", () => {
    for (const name of LOT) {
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });

  it("replays a card of the lot to the same state and hides opponent hands", () => {
    const concentrate = free("Concentrate");
    const sergeant = free("Vanguard Sergeant");
    const defs = defsOf(concentrate, sergeant);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [concentrate.id],
            base: [sergeant.id],
            mainDeck: Array<string>(6).fill(concentrate.id),
          },
          p2: { mainDeck: Array<string>(6).fill(concentrate.id) },
        },
        defs,
      );
      game.play(concentrate.id);
      resolveAll(game);
      const view = projectState(game.state, "p2");
      expect(view.players.p1.hand.every((id) => view.cards[id]!.defId === HIDDEN_DEF_ID)).toBe(
        true,
      );
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
