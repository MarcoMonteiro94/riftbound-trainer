import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { defsOf, driveWith, free, makeGame } from "./helpers";

const LOT = [
  "Hextech Anomaly",
  "Jaull-Fish",
  "Needlessly Large Yordle",
  "Card Sharp",
  "Dancing Grenade",
];

describe("lot #479: registry, rules support, determinism and projection", () => {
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
    const sharp = free("Card Sharp");
    const poro = free("Daring Poro");
    const defs = defsOf(sharp, poro);
    const run = () => {
      const game = makeGame({ p1: { hand: [sharp.id, poro.id] } }, defs);
      game.play(sharp.id);
      driveWith(game, (decision) => {
        if (decision.kind === "yesNo") return decision.seat === "p1";
        throw new Error(`Unexpected decision ${decision.kind}`);
      });
      const opponent = projectState(game.state, "p2");
      for (const handle of opponent.players.p1.hand) {
        expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
      }
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
