import { describe, expect, it } from "vitest";
import { findCatalogCard, hasRulesScript, cardRulesSupport } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { def, defsOf, free, makeGame, resolveAll } from "./helpers";

/** Lote OGN/calm+mind lote 6 (#316): as 17 cartas expressáveis na DSL atual. */
const LOT = [
  "Consult the Past",
  "Energy Conduit",
  "Falling Comet",
  "Garbage Grabber",
  "Jeweled Colossus",
  "Lecturing Yordle",
  "Pit Crew",
  "Progress Day",
  "Ravenbloom Student",
  "Riptide Rex",
  "Seal of Insight",
  "Singularity",
  "Sprite Call",
  "Sprite Mother",
  "Time Warp",
  "Unchecked Power",
  "Watchful Sentry",
];

/** Cartas que o #376 desbloqueou (lacunas de DSL cobertas). */
const NOW_SUPPORTED = [
  "Ahri - Nine-Tailed Fox",
  "Fox-Fire",
  "Ekko - Recurrent",
  "Gemcraft Seer",
  "Malzahar - Fanatic",
  "Retreat",
  "Viktor - Innovator",
];

/** Cartas do lote que só dependiam do mínimo de Might de #368, agora suportadas. */
const UNLOCKED_BY_368 = [
  "Ahri - Inquisitive",
  "Blastcone Fae",
  "Orb of Regret",
  "Smoke Screen",
  "Stupefy",
  "Thousand-Tailed Watcher",
];

/** Carta desbloqueada pelo custo "Recycle N from your trash" (#354). */
const UNLOCKED_BY_354 = ["Garbage Grabber"];

describe("lot 6 (#316): registry and rules support", () => {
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

  it("marks the cards unblocked by #376 Trainer-ready", () => {
    for (const name of NOW_SUPPORTED) {
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });

  it("marks the cards unlocked by #368 and #354 Trainer-ready", () => {
    for (const name of [...UNLOCKED_BY_368, ...UNLOCKED_BY_354]) {
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });

  it("replays a lot scenario deterministically and keeps hidden cards hidden", () => {
    const consult = free("Consult the Past");
    const sprite = free("Sprite Call");
    const progress = free("Progress Day");
    const runeDef = def("Mind Rune");
    const defs = defsOf(consult, sprite, progress, runeDef);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [consult.id, sprite.id, progress.id],
            base: [runeDef.id],
            mainDeck: Array<string>(8).fill(progress.id),
          },
          p2: { mainDeck: Array<string>(4).fill(progress.id) },
        },
        defs,
      );
      game.play(consult.id);
      resolveAll(game);
      game.play(progress.id);
      resolveAll(game);
      const hiddenCard = game.state.players.p1.hand.find(
        (id) => game.state.cards[id]!.defId === sprite.id,
      )!;
      const field = game.state.battlefields[0]!.card;
      game.edit((draft) => {
        draft.battlefields[0]!.controller = "p1";
        draft.runePools.p1.universal = 1;
      });
      game.apply({ type: "hide", seat: "p1", cardId: hiddenCard, battlefieldId: field });
      const facedown = game.state.battlefields[0]!.facedown!;
      const opponent = projectState(game.state, "p2");
      expect(opponent.battlefields[0]!.facedown).not.toBe(facedown);
      expect(opponent.cards[opponent.battlefields[0]!.facedown!]!.defId).toBe(HIDDEN_DEF_ID);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
