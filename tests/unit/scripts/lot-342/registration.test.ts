import { describe, expect, it } from "vitest";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { defsOf, driveWith, free, makeGame, namedIn, setPool } from "./helpers";

/** Lote #342: as 19 cartas da issue, incluindo as 12 já cobertas por issues de engine. */
const LOT = [
  "Karthus - Eternal",
  "Find Your Center",
  "Leona - Zealot",
  "Aspirant's Climb",
  "Hallowed Tomb",
  "The Grand Plaza",
  "Renata Glasc - Chem-Baroness",
  "Zilean - Time Mage",
  "Red Brambleback",
  "The List",
  "Poppy - Paragon",
  "Ivern - Friend to All",
  "Ivern - Green Father",
  "Gutter Palace",
  "Endless Riches",
  "Corrupted Dragon",
  "Shady Spectacles",
  "Svellsongur",
  "Blue Sentinel",
] as const;

describe("lot #342: registry, rules support, replay and hidden information", () => {
  it("every script passes buildScriptMap and is registered by name", () => {
    const modules = CARD_SCRIPT_MODULES.filter((module) =>
      (LOT as readonly string[]).includes((module as { name: string }).name),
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

  it("replays deterministically", () => {
    const karthus = free("Karthus - Eternal");
    const broker = free("Honest Broker");
    const vengeance = free("Vengeance");
    const poro = free("Daring Poro");
    const defs = defsOf(karthus, broker, vengeance, poro);
    const run = () => {
      const game = makeGame(
        {
          p1: { base: [karthus.id, broker.id], hand: [vengeance.id] },
          p2: { mainDeck: Array<string>(4).fill(poro.id) },
        },
        defs,
      );
      const [target] = namedIn(game, "p1", "base", broker.id);
      game.play(vengeance.id);
      driveWith(game, (decision) => {
        if (decision.kind === "chooseObjects") return [target!];
        if (decision.kind === "orderItems") return [...(decision.options as readonly string[])];
        throw new Error(`Unexpected decision ${decision.kind}`);
      });
      expect(namedIn(game, "p1", "base", "token:Gold")).toHaveLength(2);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });

  it("keeps the opponent's hand hidden in the projection", () => {
    const renata = free("Renata Glasc - Chem-Baroness");
    const poro = free("Daring Poro");
    const defs = defsOf(renata, poro);
    const game = makeGame(
      { p1: { legend: renata.id, hand: [poro.id] }, p2: { hand: [poro.id] } },
      defs,
    );
    setPool(game, 1);
    const opponent = projectState(game.state, "p2");
    for (const handle of opponent.players.p1.hand) {
      expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
    }
    expect(opponent.cards[game.state.players.p1.hand[0]!]).toBeUndefined();
  });
});
