import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { hashState, projectState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { buildScriptMap } from "@/lib/sim/scripts";
import { def, defsOf, driveWith, free, makeGame } from "./helpers";

const LOT = [
  "Nocturne - Horrifying",
  "Stacked Deck",
  "Twisted Fate - Gambler",
  "Reinforce",
  "The Candlelit Sanctum",
  "Rek'sai - Void Burrower",
  "Void Hatchling",
  "Void Rush",
  "Called Shot",
  "Rek'Sai - Swarm Queen",
  "Apprentice Smith",
  "Ornn - Blacksmith",
  "Minefield",
  "Ravenbloom Conservatory",
  "Keeper's Verdict",
  "Double Trouble",
  "Ivern - Nurturer",
  "Diana - Lunari",
  "Fate Weaver",
  "Lightning Rush",
  "Wild Claw",
  "Pakaa Protector",
] as const;

/** Cards of the lot excluded because the current DSL cannot express them (issue #460). */
const NOT_EXPRESSIBLE = [
  "Nocturne - Horrifying",
  "Twisted Fate - Gambler",
  "Void Hatchling",
  "Rek'Sai - Swarm Queen",
  "Lightning Rush",
] as const;

const IMPLEMENTED = LOT.filter((name) => !(NOT_EXPRESSIBLE as readonly string[]).includes(name));

describe("issue #345: registry and rules support", () => {
  it("registers every expressible card of the lot as Trainer-ready", () => {
    const modules = CARD_SCRIPT_MODULES.filter((module) =>
      (IMPLEMENTED as readonly string[]).includes((module as { name: string }).name),
    );
    expect(modules).toHaveLength(IMPLEMENTED.length);
    expect(Object.keys(buildScriptMap(modules)).sort()).toEqual([...IMPLEMENTED].sort());
    for (const name of IMPLEMENTED) {
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });

  it("replays deterministically and keeps hidden hands hidden", () => {
    const stacked = def("Stacked Deck");
    const poro = free("Daring Poro");
    const gust = free("Gust");
    const defs = defsOf(stacked, poro, gust);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [stacked.id],
            mainDeck: [poro.id, gust.id, gust.id, gust.id, gust.id],
          },
          p2: { hand: [gust.id], mainDeck: Array<string>(5).fill(gust.id) },
        },
        defs,
      );
      game.edit((draft) => void (draft.runePools.p1.energy = 1));
      game.play(stacked.id);
      driveWith(game, (decision) => {
        if (decision.kind === "chooseObjects") return [(decision.options as string[])[0]!];
        if (decision.kind === "orderItems") return decision.options as string[];
        throw new Error(`Unexpected decision ${decision.kind}`);
      });
      const view = projectState(game.state, "p2");
      for (const handle of game.state.players.p1.hand) {
        expect(view.cards[handle]).toBeUndefined();
      }
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
