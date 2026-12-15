import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { def, defsOf, free, makeGame, resolveAll } from "./helpers";

/** UNL/calm+mind lot 4 (#329): 18 cards expressible in the current DSL. */
const LOT = [
  "Vex - Mocking",
  "Wuju Apprentice",
  "Chakram Dancer",
  "Crescent Strike",
  "Deadly Flourish",
  "Dramatic Visionary",
  "Eclipse",
  "Keeper of Masks",
  "Moonlight Affliction",
  "Ruined Rex",
  "Smoke and Mirrors",
  "Soul Shepherd",
  "Spectral Centaur",
  "Sprite Burst",
  "Sprite Fountain",
  "Sprite Queen",
  "Sumpworks Map",
  "Turn to Dust",
];

/** Cards of the lot blocked by the engine gaps of #421. */
const EXCLUDED = ["LeBlanc - Everywhere At Once", "Lillia - Fae Fawn"];

describe("lot #329: registry and rules support", () => {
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

  it("leaves the cards blocked by engine gaps out until #421 is done", () => {
    for (const name of EXCLUDED) {
      expect(hasRulesScript(name), name).toBe(false);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(false);
    }
  });

  it("replays deterministically and keeps hidden hands and facedown cards hidden", () => {
    const keeper = free("Keeper of Masks");
    const smoke = free("Smoke and Mirrors");
    const defs = defsOf(keeper, smoke, def("Mind Rune"), free("Gust"));

    const hidden = makeGame(
      {
        p1: { hand: [keeper.id, smoke.id], base: [def("Mind Rune").id] },
        p2: {},
      },
      defs,
    );
    const smokeId = hidden.state.players.p1.hand.find(
      (id) => hidden.state.cards[id]!.defId === smoke.id,
    )!;
    const field = hidden.state.battlefields[0]!.card;
    hidden.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
      draft.runePools.p1.universal = 1;
    });
    hidden.apply({ type: "hide", seat: "p1", cardId: smokeId, battlefieldId: field });
    const opponent = projectState(hidden.state, "p2");
    expect(opponent.cards[opponent.battlefields[0]!.facedown!]!.defId).toBe(HIDDEN_DEF_ID);
    for (const handle of opponent.players.p1.hand) {
      expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
    }
    for (const real of hidden.state.players.p1.hand) {
      expect(opponent.cards[real]).toBeUndefined();
    }

    const run = () => {
      const game = makeGame(
        {
          p1: { hand: [keeper.id], mainDeck: Array<string>(6).fill(free("Gust").id) },
          p2: { mainDeck: Array<string>(6).fill(free("Gust").id) },
        },
        defs,
      );
      game.play(keeper.id);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
