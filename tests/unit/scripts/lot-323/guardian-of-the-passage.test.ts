import { describe, expect, it } from "vitest";
import { moveCard } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { becomeField, defsOf, free, makeGame, namedIn, placeAt, settle } from "./helpers";

const guardian = free("Guardian of the Passage");
const unit = free("Vanguard Sergeant");
const gear = free("Brutalizer");
const spell = free("Gust");
const filler = free("Cull");
const defs = defsOf(guardian, unit, gear, spell, filler);

function stage(accept: boolean) {
  const game = makeGame(
    {
      p1: {
        hand: [unit.id, gear.id, spell.id],
        base: [guardian.id],
        mainDeck: Array<string>(8).fill(filler.id),
      },
      p2: { base: [unit.id], mainDeck: Array<string>(8).fill(filler.id) },
    },
    defs,
  );
  const [unitInHand] = namedIn(game, "p1", "hand", unit.id);
  const [gearInHand] = namedIn(game, "p1", "hand", gear.id);
  const [spellInHand] = namedIn(game, "p1", "hand", spell.id);
  const [enemyUnit] = namedIn(game, "p2", "base", unit.id);
  const [guardianId] = namedIn(game, "p1", "base", guardian.id);
  game.edit((draft) => {
    moveCard(draft, gearInHand!, { zone: "trash", seat: "p1" });
    moveCard(draft, unitInHand!, { zone: "trash", seat: "p1" });
    moveCard(draft, spellInHand!, { zone: "trash", seat: "p1" });
    moveCard(draft, enemyUnit!, { zone: "trash", seat: "p2" });
  });
  const [returnUnit] = namedIn(game, "p1", "trash", unit.id);
  const [returnGear] = namedIn(game, "p1", "trash", gear.id);
  becomeField(game, 0, "Vanguard Sergeant", "p1");
  placeAt(game, 0, "p1", [guardianId!]);
  game.apply({ type: "endTurn", seat: "p1" });
  settle(game);
  game.apply({ type: "endTurn", seat: "p2" });
  settle(game);
  let options: readonly string[] | undefined;
  let asked = false;
  for (let guard = 0; guard < 40; guard++) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "chooseObjects") {
        options = decision.options as readonly string[];
        const pick = options.includes(returnUnit!) ? returnUnit! : options[0]!;
        game.decide([pick]);
      } else if (decision.kind === "yesNo") {
        asked = true;
        game.decide(accept);
      } else throw new Error(`Unexpected decision ${decision.kind}`);
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return { game, options, asked, returnUnit: returnUnit!, returnGear: returnGear! };
  }
  throw new Error("The chain did not settle");
}

describe("Guardian of the Passage: When I hold, you may return a unit or gear from your trash to your hand.", () => {
  it("is registered with the hold trigger and may return", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Guardian of the Passage")).toBe(true);
    expect(CARD_SCRIPTS["Guardian of the Passage"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: ["unit", "gear"], zone: "trash", controller: "friendly" },
              count: { exact: 1 },
              bind: "card",
            },
            { kind: "returnToHand", target: { bound: "card" } },
          ],
        },
      },
    });
  });

  it("offers only your unit or gear in the trash and returns the chosen one", () => {
    const { game, options, asked, returnUnit, returnGear } = stage(true);
    expect(asked).toBe(true);
    expect([...options!].sort()).toEqual([returnUnit, returnGear].sort());
    expect(namedIn(game, "p1", "hand", unit.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", unit.id)).toHaveLength(0);
    expect(namedIn(game, "p2", "trash", unit.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", spell.id)).toHaveLength(1);
  });

  it("declining leaves the trash untouched", () => {
    const { game, asked, returnUnit } = stage(false);
    expect(asked).toBe(true);
    expect(namedIn(game, "p1", "hand", unit.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "trash", unit.id)).toEqual([returnUnit]);
  });
});
