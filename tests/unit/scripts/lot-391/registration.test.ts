import { describe, expect, it } from "vitest";
import { findCatalogCard, hasRulesScript, cardRulesSupport } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { buildScriptMap } from "@/lib/sim/scripts";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll } from "../lot-319/helpers";

const LOT = ["Perched Grimwyrm", "Rek'Sai - Breacher", "Rengar - Pouncing", "Sudden Storm"];

describe("lot #391: registry and rules support", () => {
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
    const storm = free("Sudden Storm");
    const poro = free("Daring Poro");
    const defs = defsOf(storm, poro);
    const run = () => {
      const game = makeGame(
        {
          p1: { hand: [storm.id], base: [poro.id] },
          p2: { hand: [poro.id] },
        },
        defs,
      );
      const [unit] = namedIn(game, "p1", "base", poro.id);
      placeAt(game, 0, "p1", [unit!]);
      game.play(storm.id);
      if (game.state.pendingDecision?.kind === "chooseObjects") {
        game.decide(game.state.pendingDecision.options as never);
      }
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
