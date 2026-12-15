import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

/** UNL/order+calm+mind lot 3 (#328): 20 cards, the last 4 closed by #417. */
const LOT = [
  "Shadow's Call",
  "Shepherd's Heirloom",
  "Soul Harvest",
  "Starhound",
  "The Ruination",
  "Vi - Peacekeeper",
  "Mirror Image",
  "Allay, Eager Admirer",
  "Combat Experience",
  "Enthusiastic Promoter",
  "Frisky Hunter",
  "Herald of Spring",
  "Honeyfruit",
  "Iascylla",
  "Skyward Strike",
  "Trevor Snoozebottom",
  "LeBlanc - Fragmented",
  "LeBlanc - Deceiver",
  "Shadow Watcher",
  "Forgotten Signpost",
];

describe("lot #328: registry and rules support", () => {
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

  it("registers the cards unblocked by issue #417", () => {
    for (const name of [
      "LeBlanc - Fragmented",
      "LeBlanc - Deceiver",
      "Shadow Watcher",
      "Forgotten Signpost",
    ]) {
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });

  it("replays deterministically and keeps hidden hands hidden", () => {
    const call = free("Shadow's Call");
    const poro = free("Daring Poro");
    const gust = free("Gust");
    const defs = defsOf(call, poro, gust);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [call.id],
            base: [poro.id],
            mainDeck: Array<string>(6).fill(gust.id),
          },
          p2: { mainDeck: Array<string>(6).fill(gust.id) },
        },
        defs,
      );
      game.play(call.id);
      resolveAll(game);
      const opponent = projectState(game.state, "p2");
      for (const handle of opponent.players.p1.hand) {
        expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
      }
      for (const real of game.state.players.p1.hand) {
        expect(opponent.cards[real]).toBeUndefined();
      }
      expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(2);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
