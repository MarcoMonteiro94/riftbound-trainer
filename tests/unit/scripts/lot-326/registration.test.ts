import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { defsOf, drive, free, makeGame, namedIn, placeAt } from "./helpers";

/** UNL/fury+chaos+body+calm+mind lot 1 (#326). */
const LOT = [
  "Pyke - Bloodharbor Ripper",
  "Rengar - Pridestalker",
  "Angler Beast",
  "Blast Cone",
  "Diana - No Longer Human",
  "Evershade Stalker",
  "Megatusk",
  "Pyke - Returned",
  "Scryer's Bloom",
  "Star-Crossed",
  "Vicious Snapjaws",
  "Void Assault",
  "Vex - Gloomist",
  "Blood Rose",
  "Concentrate",
  "Crowd Favorite",
];

/** Cards blocked by engine gaps (issue #412). */
const EXCLUDED = ["Death from Below", "Moonfall", "Syndra - Transcendent", "Shadow"];

describe("UNL/fury+chaos+body+calm+mind lot 1 (#326): registry and rules support", () => {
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

  it("leaves the cards blocked by engine gaps out until #412 is done", () => {
    for (const name of EXCLUDED) {
      expect(hasRulesScript(name), name).toBe(false);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(false);
    }
  });

  it("replays a lot scenario deterministically and keeps hidden hands hidden", () => {
    const blastCone = free("Blast Cone");
    const starCrossed = free("Star-Crossed");
    const sergeant = free("Vanguard Sergeant");
    const poro = free("Daring Poro");
    const defs = defsOf(blastCone, starCrossed, sergeant, poro);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [blastCone.id, starCrossed.id],
            base: [sergeant.id],
            mainDeck: [poro.id, poro.id, poro.id, poro.id],
          },
          p2: { base: [poro.id], mainDeck: [poro.id, poro.id, poro.id, poro.id] },
        },
        defs,
      );
      const [enemy] = namedIn(game, "p2", "base", poro.id);
      placeAt(game, 0, "p2", [enemy!]);
      game.play(blastCone.id);
      drive(game, (decision) => {
        if (decision.kind === "chooseObjects") {
          const options = decision.options as readonly string[];
          return [options[0]!];
        }
        if (decision.kind === "yesNo") return true;
        if (decision.kind === "chooseLocation") {
          const options = decision.options as readonly string[];
          return options[options.length - 1]!;
        }
        return [];
      });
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
