import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt } from "./helpers";

const vi = free("Vi - Peacekeeper");
const poro = free("Daring Poro");
const defs = defsOf(vi, poro);

describe("Vi - Peacekeeper: [Ambush]. When I attack, [Stun] an enemy unit here.", () => {
  it("is registered with Ambush and the attack stun trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Vi - Peacekeeper")).toBe(true);
    expect(CARD_SCRIPTS["Vi - Peacekeeper"]!.keywords).toEqual([{ id: "ambush" }]);
    expect(CARD_SCRIPTS["Vi - Peacekeeper"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy", location: "here" },
            count: { exact: 1 },
            bind: "enemy",
          },
          { kind: "stun", target: { bound: "enemy" } },
        ],
      },
    });
  });

  it("offers only enemy units at the attacked battlefield and stuns the chosen one", () => {
    const game = makeGame(
      {
        p1: { base: [vi.id] },
        p2: { base: [poro.id, poro.id, poro.id] },
      },
      defs,
    );
    const [attacker] = namedIn(game, "p1", "base", vi.id);
    const [hereA, hereB, away] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p2", [hereA!, hereB!]);
    placeAt(game, 1, "p2", [away!]);
    game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [attacker!],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    for (let guard = 0; guard < 40; guard += 1) {
      const decision = game.state.pendingDecision;
      if (decision !== null) {
        expect(decision.kind).toBe("chooseObjects");
        const options = decision.options as readonly string[];
        expect([...options].sort()).toEqual([hereA!, hereB!].sort());
        expect(options).not.toContain(away!);
        game.decide([hereA!]);
        continue;
      }
      if (game.state.chain.items.length > 0) {
        game.passBoth();
        continue;
      }
      break;
    }
    expect(game.state.cards[hereA!]!.stunned).toBe(true);
    expect(game.state.cards[hereB!]!.stunned).toBeUndefined();
    expect(game.state.cards[away!]!.stunned).toBeUndefined();
  });
});
