import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, projectState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { conditionSchema, effectOpSchema, triggerConditionSchema } from "@/lib/sim/scripts/schema";
import { defsOf, free, makeGame, type Game } from "./helpers";

const LOT = [
  "Sanction",
  "Sandstone Chimera",
  "Tomb-Raider Barbara",
  "Nasus - Curator of the Sands",
];

const gust = free("Gust");

describe("issue #433: DSL schema", () => {
  it("accepts boundEmpowered and the abilityCost trigger filter", () => {
    expect(conditionSchema.parse({ kind: "boundEmpowered", bound: "gear" })).toEqual({
      kind: "boundEmpowered",
      bound: "gear",
    });
    expect(conditionSchema.safeParse({ kind: "boundEmpowered", bound: "" }).success).toBe(false);
    expect(
      triggerConditionSchema.parse({
        event: "abilityActivated",
        player: "you",
        abilityCost: { op: "gte", value: 7 },
      }),
    ).toEqual({
      event: "abilityActivated",
      player: "you",
      abilityCost: { op: "gte", value: 7 },
    });
    expect(
      triggerConditionSchema.safeParse({ event: "abilityActivated", abilityCost: 7 }).success,
    ).toBe(false);
  });

  it("accepts channelLimit as an effect op", () => {
    expect(effectOpSchema.parse({ kind: "channelLimit", amount: 1 })).toEqual({
      kind: "channelLimit",
      amount: 1,
    });
    expect(effectOpSchema.safeParse({ kind: "channelLimit", amount: -1 }).success).toBe(false);
  });
});

describe("issue #433: registered cards and rules support", () => {
  it("registers every card of the lot as Trainer-ready", () => {
    for (const name of LOT) {
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });
});

describe("issue #433: projection keeps hands hidden", () => {
  it("does not reveal the opponent's hand", () => {
    const barbara = free("Tomb-Raider Barbara");
    const game: Game = makeGame(
      {
        p1: { hand: [gust.id], mainDeck: Array<string>(5).fill(gust.id) },
        p2: { hand: [gust.id], mainDeck: Array<string>(5).fill(gust.id) },
      },
      defsOf(barbara, gust),
    );
    const view = projectState(game.state, "p1");
    for (const handle of view.players.p2.hand) {
      expect(view.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
    }
    expect(view.cards[game.state.players.p2.hand[0]!]).toBeUndefined();
  });
});
