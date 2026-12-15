import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

/** Lacunas da DSL fechadas em #436: as 5 cartas que faltavam do lote #334. */
const LOT = [
  "Piltovan Forge",
  "Risen Altar",
  "Sandswept Tomb",
  "Threshold of the Gray",
  "Heimerdinger - Inventor",
];

describe("lot #436: registry and rules support", () => {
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
    const surge = free("Shock Blast");
    const sergeant = free("Vanguard Sergeant");
    const filler = free("Gust");
    const defs = defsOf(surge, sergeant, filler);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [surge.id, filler.id],
            base: [sergeant.id],
            mainDeck: Array<string>(6).fill(filler.id),
          },
          p2: {
            hand: [filler.id],
            mainDeck: Array<string>(6).fill(filler.id),
          },
        },
        defs,
      );
      game.edit((draft) => {
        draft.runePools.p1.energy = 2;
        draft.runePools.p1.power.mind = 1;
      });
      resolveAll(game);
      const opponent = projectState(game.state, "p2");
      for (const handle of opponent.players.p1.hand) {
        expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
      }
      expect(opponent.cards[game.state.players.p1.hand[0]!]).toBeUndefined();
      expect(namedIn(game, "p1", "hand", filler.id)).toHaveLength(1);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
