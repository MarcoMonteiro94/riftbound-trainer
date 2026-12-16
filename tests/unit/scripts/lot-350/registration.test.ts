import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import {
  DEFAULT_RULES,
  hasKeyword,
  HIDDEN_DEF_ID,
  hashState,
  projectState,
} from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { defsOf, driveWith, free, makeGame, namedIn, resolveAll } from "./helpers";

/**
 * OGN+OPP+SFD/fury+chaos+body+order+calm lote 2 (#350).
 *
 * Solari Chief, En Garde, Wizened Elder e Angle Shot já vinham do #309
 * (tests/unit/scripts/issue-309.test.ts). Lucian - Purifier veio da issue de
 * engine #513 (tests/unit/scripts/lot-513) e Spirit's Refuge da #512.
 */
const LOT = [
  "Bilgewater Bully",
  "Cannon Barrage",
  "Lee Sin - Centered",
  "Solari Chief",
  "Vanguard Helm",
  "En Garde",
  "Solari Shrine",
  "Wielder of Water",
  "Wizened Elder",
  "Loyal Poro",
  "Angle Shot",
  "Relentless Pursuit",
  "Temptation",
  "Vex - Cheerless",
  "Lucian - Purifier",
  "Spirit's Refuge",
];

describe("lot #350: registry, schemas and deterministic replay", () => {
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
    const bully = free("Bilgewater Bully");
    const poro = free("Daring Poro");
    const pit = free("Pit Rookie");
    const gust = free("Gust");
    const defs = defsOf(bully, poro, pit, gust);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [bully.id, pit.id, gust.id],
            mainDeck: Array<string>(6).fill(poro.id),
          },
          p2: { mainDeck: Array<string>(6).fill(poro.id) },
        },
        defs,
      );
      game.play(bully.id);
      resolveAll(game);
      game.play(pit.id);
      driveWith(game, (decision) => {
        if (decision.kind === "chooseObjects") {
          return [decision.options[0] as string];
        }
        if (decision.kind === "yesNo") return true;
        throw new Error(`Unexpected decision ${decision.kind}`);
      });
      const [bullyId] = namedIn(game, "p1", "base", bully.id);
      expect(
        hasKeyword(game.state, game.defs, bullyId!, "ganking", DEFAULT_RULES.effectProviders),
      ).toBe(true);
      const opponent = projectState(game.state, "p2");
      expect(opponent.cards[game.state.players.p1.hand[0]!]).toBeUndefined();
      for (const handle of opponent.players.p1.hand) {
        expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
      }
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
