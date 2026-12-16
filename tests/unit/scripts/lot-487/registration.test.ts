import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { HIDDEN_DEF_ID, hashState, projectState } from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import {
  cardScriptSchema,
  conditionSchema,
  effectSpecSchema,
  objectFilterSchema,
  stepSchema,
} from "@/lib/sim/scripts/schema";
import { def, defsOf, free, makeGame, namedIn, setPool } from "./helpers";

const LOT = [
  "Elder Dragon",
  "Galio - Indefatigable",
  "Sacred Protector",
  "Alpha Wildclaw",
  "Vilemaw",
  "Gangplank - Naval",
  "Esteemed Hierophant",
  "Ol' Poro",
  "Mel - Newly Awakened",
];

describe("lot #487: registry, schemas and deterministic replay", () => {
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

  it("accepts the new filters, conditions, events and modifies", () => {
    expect(objectFilterSchema.safeParse({ mightBelowSource: true }).success).toBe(true);
    expect(objectFilterSchema.safeParse({ mightBelowSource: false }).success).toBe(false);
    expect(
      conditionSchema.safeParse({
        kind: "turnsStarted",
        whose: "you",
        compare: { op: "lte", value: 3 },
      }).success,
    ).toBe(true);
    expect(
      conditionSchema.safeParse({ kind: "eventSourceType", sourceType: "spell" }).success,
    ).toBe(true);
    expect(conditionSchema.safeParse({ kind: "eventBy", whose: "opponent" }).success).toBe(true);
    expect(
      conditionSchema.safeParse({ kind: "eventAmount", compare: { op: "lt", value: 0 } }).success,
    ).toBe(true);
    expect(conditionSchema.safeParse({ kind: "eventChooses", value: true }).success).toBe(true);
    expect(
      stepSchema.safeParse({
        kind: "chooseEachLocation",
        filter: { type: "unit", controller: "enemy" },
        count: { upTo: 1 },
        bind: "enemies",
      }).success,
    ).toBe(true);
    expect(
      stepSchema.safeParse({
        kind: "chooseEachLocation",
        filter: { type: "unit" },
        count: { upTo: 1 },
        bind: "",
      }).success,
    ).toBe(false);
    expect(
      effectSpecSchema.safeParse({
        affects: "self",
        op: { kind: "restriction", action: "dealCombatDamage" },
        duration: "whileSourceOnBoard",
      }).success,
    ).toBe(true);
    const modify = cardScriptSchema.safeParse({
      name: "Modify Probe",
      abilities: [
        {
          id: "addMinusOne",
          kind: "replacement",
          event: "wouldGiveMight",
          filter: { type: "unit" },
          mode: "as",
          replaceWith: [{ kind: "modifyEvent", mightAmount: { add: -1 } }],
        },
      ],
    });
    expect(modify.success).toBe(true);
    expect(
      cardScriptSchema.safeParse({
        name: "Wrong Modify Probe",
        abilities: [
          {
            id: "wrong",
            kind: "replacement",
            event: "dealDamage",
            filter: { type: "unit" },
            mode: "as",
            replaceWith: [{ kind: "modifyEvent", mightAmount: { add: -1 } }],
          },
        ],
      }).success,
    ).toBe(false);
  });

  it("replays deterministically and keeps hidden hands hidden", () => {
    const dragon = free("Elder Dragon");
    const poro = free("Daring Poro");
    const defs = defsOf(dragon, poro);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [dragon.id, poro.id],
            mainDeck: Array<string>(6).fill(poro.id),
          },
          p2: { base: [poro.id], mainDeck: Array<string>(6).fill(poro.id) },
        },
        defs,
      );
      setPool(game, 12);
      game.play(dragon.id);
      for (let guard = 0; guard < 20; guard += 1) {
        if (game.state.pendingDecision?.kind === "chooseObjects") {
          game.decide([]);
          continue;
        }
        if (game.state.chain.items.length > 0) {
          game.passBoth();
          continue;
        }
        break;
      }
      const opponent = projectState(game.state, "p2");
      for (const handle of opponent.players.p1.hand) {
        expect(opponent.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
      }
      expect(opponent.cards[game.state.players.p1.hand[0]!]).toBeUndefined();
      expect(namedIn(game, "p1", "base", dragon.id)).toHaveLength(1);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
    expect(def("Elder Dragon").name).toBe("Elder Dragon");
  });
});
