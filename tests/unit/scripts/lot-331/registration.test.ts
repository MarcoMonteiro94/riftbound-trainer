import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

/** VEN/fury+chaos+body+calm+mind lot 1 (#331): all 24 cards after #427 closed the engine gaps. */
const LOT = [
  "Dominus",
  "Akali - Rogue Assassin",
  "Shuriken Flip",
  "Decree of Discord",
  "Kinkou Lifeblade",
  "Mask Mother",
  "Mel - Defiant Soul",
  "Ocean Drake",
  "Ravenbloom Prefect",
  "Shadow Order Disciple",
  "Shadows of the Past",
  "Twilight Step",
  "Up from the Deep",
  "Wind and Ghosts",
  "Baccai Witherclaw",
  "Brutal Hunter",
  "Fretful Feline",
  "Jagged Cutlass",
  "Mel - Soul's Reflection",
  "Hextech Disc",
  "Stargazer",
  "Guttural Roar",
  "Zed - Without a Sound",
  "Rebuttal",
];

describe("lot #331: registry and rules support", () => {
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
    const wind = free("Wind and Ghosts");
    const poro = free("Daring Poro");
    const gust = free("Gust");
    const defs = defsOf(wind, poro, gust);
    const run = () => {
      const game = makeGame(
        {
          p1: { hand: [wind.id, poro.id], mainDeck: Array<string>(6).fill(gust.id) },
          p2: { base: [poro.id], mainDeck: Array<string>(6).fill(gust.id) },
        },
        defs,
      );
      const [enemy] = namedIn(game, "p2", "base", poro.id);
      game.edit((draft) => {
        draft.battlefields[0]!.units.push(enemy!);
        draft.players.p2.base = draft.players.p2.base.filter((id) => id !== enemy);
      });
      game.play(wind.id);
      resolveAll(game);
      const opponent = projectState(game.state, "p2");
      for (const handle of opponent.players.p1.hand) {
        expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
      }
      expect(opponent.cards[game.state.players.p1.hand[0]!]).toBeUndefined();
      expect(namedIn(game, "p2", "banishment", poro.id)).toHaveLength(1);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
