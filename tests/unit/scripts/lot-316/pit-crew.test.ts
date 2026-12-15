import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { cast, def, defsOf, free, makeGame, namedIn } from "./helpers";

const pitCrew = free("Pit Crew");
const gear = free("Seal of Insight");
const spell = free("Progress Day");
const defs = defsOf(pitCrew, gear, spell, def("Mind Rune"));

describe("Pit Crew: When you play a gear, ready me.", () => {
  it("is registered", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Pit Crew")).toBe(true);
  });

  it("readies itself when its controller plays a gear", () => {
    const game = makeGame({ p1: { hand: [gear.id], base: [pitCrew.id] } }, defs);
    const [crew] = namedIn(game, "p1", "base", pitCrew.id);
    game.edit((draft) => {
      draft.cards[crew!]!.exhausted = true;
    });
    cast(game, gear.id);
    expect(game.state.cards[crew!]!.exhausted).toBe(false);
  });

  it("does not trigger for a spell or for an enemy's gear", () => {
    const ownSpell = makeGame({ p1: { hand: [spell.id], base: [pitCrew.id] } }, defs);
    const [crew] = namedIn(ownSpell, "p1", "base", pitCrew.id);
    ownSpell.edit((draft) => {
      draft.cards[crew!]!.exhausted = true;
    });
    cast(ownSpell, spell.id);
    expect(ownSpell.state.cards[crew!]!.exhausted).toBe(true);

    const enemyGear = makeGame(
      {
        p1: { base: [pitCrew.id] },
        p2: { hand: [gear.id], base: [pitCrew.id] },
      },
      defs,
    );
    const [p1Crew] = namedIn(enemyGear, "p1", "base", pitCrew.id);
    enemyGear.edit((draft) => {
      draft.cards[p1Crew!]!.exhausted = true;
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    cast(enemyGear, gear.id);
    expect(enemyGear.state.cards[p1Crew!]!.exhausted).toBe(true);
    expect(namedIn(enemyGear, "p2", "base", gear.id)).toHaveLength(1);
  });
});
