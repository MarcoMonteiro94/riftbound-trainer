import { describe, expect, it } from "vitest";
import { moveCard } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { becomeField, conquerWith, defsOf, free, makeGame, namedIn, type Game } from "./helpers";

const temple = free("Veiled Temple");
const unit = free("Vanguard Sergeant");
const gear = free("Fresh Beans");
const axe = free("Blighted Battleaxe");
const defs = defsOf(temple, unit, gear, axe);

function conquer() {
  const game = makeGame(
    {
      p1: { base: [unit.id, gear.id, axe.id] },
    },
    defs,
  );
  becomeField(game, 0, "Veiled Temple", null);
  const [mine] = namedIn(game, "p1", "base", unit.id);
  conquerWith(game, [mine!], 0);
  return {
    game,
    mine: mine!,
    gear: namedIn(game, "p1", "base", gear.id)[0]!,
    axe: namedIn(game, "p1", "base", axe.id)[0]!,
  };
}

function runDecisions(game: Game, answers: { pick?: string; yes: boolean[] }) {
  let asked = 0;
  for (let guard = 0; guard < 40; guard++) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "chooseObjects") game.decide([answers.pick ?? decision.options[0]!]);
      else if (decision.kind === "yesNo") game.decide(answers.yes[asked++] ?? false);
      else throw new Error(`Unexpected decision ${decision.kind}`);
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return asked;
  }
  throw new Error("The chain did not settle");
}

describe("Veiled Temple: When you conquer here, you may ready a friendly gear. If it's an Equipment, you may detach it.", () => {
  it("is registered with the conquer-here trigger and outer may", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Veiled Temple")).toBe(true);
    expect(CARD_SCRIPTS["Veiled Temple"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", player: "you", here: true },
      effect: { kind: "may" },
    });
  });

  it("readies a chosen friendly gear and does not offer detach for a non-Equipment", () => {
    const { game, gear: gearId, axe: axeId } = conquer();
    game.edit((draft) => {
      draft.cards[gearId]!.exhausted = true;
      draft.cards[axeId]!.exhausted = true;
    });
    const asked = runDecisions(game, { pick: gearId, yes: [true] });
    expect(asked).toBe(1);
    expect(game.state.cards[gearId]!.exhausted).toBe(false);
    expect(game.state.cards[axeId]!.exhausted).toBe(true);
  });

  it("readies and may detach a chosen Equipment, or keeps it attached when declining detach", () => {
    const detach = conquer();
    detach.game.edit((draft) => {
      draft.cards[detach.axe]!.exhausted = true;
      moveCard(draft, detach.axe, { zone: "battlefield", battlefield: 0, slot: "gear" });
      draft.cards[detach.axe]!.attachedTo = detach.mine;
    });
    const asked = runDecisions(detach.game, { pick: detach.axe, yes: [true, true] });
    expect(asked).toBe(2);
    expect(detach.game.state.cards[detach.axe]!.exhausted).toBe(false);
    expect(detach.game.state.cards[detach.axe]!.attachedTo).toBeUndefined();

    const keep = conquer();
    keep.game.edit((draft) => {
      draft.cards[keep.axe]!.exhausted = true;
      moveCard(draft, keep.axe, { zone: "battlefield", battlefield: 0, slot: "gear" });
      draft.cards[keep.axe]!.attachedTo = keep.mine;
    });
    runDecisions(keep.game, { pick: keep.axe, yes: [true, false] });
    expect(keep.game.state.cards[keep.axe]!.exhausted).toBe(false);
    expect(keep.game.state.cards[keep.axe]!.attachedTo).toBe(keep.mine);
  });

  it("declining the may leaves the gear exhausted", () => {
    const { game, gear: gearId } = conquer();
    game.edit((draft) => {
      draft.cards[gearId]!.exhausted = true;
    });
    const asked = runDecisions(game, { pick: gearId, yes: [false] });
    expect(asked).toBe(1);
    expect(game.state.cards[gearId]!.exhausted).toBe(true);
  });
});
