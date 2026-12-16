import { describe, expect, it } from "vitest";
import { moveCard } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, dummy, free, makeGame, mightOf, namedIn, placeAt, resolveAll } from "./helpers";

const lee = free("Lee Sin - Centered");
const ally = dummy("friendly-ally", 2);
const defs = defsOf(lee, ally);

describe("Lee Sin - Centered: [Accelerate]. Other buffed friendly units at my battlefield have +2 Might.", () => {
  it("is registered with Accelerate and the buffed-here passive", () => {
    expect(CARD_SCRIPTS["Lee Sin - Centered"]!.keywords).toEqual([{ id: "accelerate" }]);
    expect(CARD_SCRIPTS["Lee Sin - Centered"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: {
            type: "unit",
            controller: "friendly",
            buffed: true,
            location: "hereBattlefield",
            self: false,
          },
          op: { kind: "modifyMight", amount: 2 },
          duration: "whileSourceOnBoard",
        },
      ],
    });
  });

  it("enters ready when Accelerate is paid and exhausted otherwise", () => {
    const paid = makeGame({ p1: { hand: [lee.id] } }, defs);
    paid.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.universal = 1;
    });
    paid.play(lee.id);
    expect(paid.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    paid.decide(true);
    resolveAll(paid);
    const [ready] = namedIn(paid, "p1", "base", lee.id);
    expect(paid.state.cards[ready!]!.exhausted).toBe(false);

    const unpaid = makeGame({ p1: { hand: [lee.id] } }, defs);
    unpaid.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.universal = 1;
    });
    unpaid.play(lee.id);
    expect(unpaid.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    unpaid.decide(false);
    resolveAll(unpaid);
    const [exhausted] = namedIn(unpaid, "p1", "base", lee.id);
    expect(unpaid.state.cards[exhausted!]!.exhausted).toBe(true);
  });

  it("gives +2 Might only to other buffed friendly units at Lee Sin's battlefield", () => {
    const game = makeGame(
      {
        p1: {
          base: [lee.id, ally.id, ally.id, ally.id, ally.id],
        },
      },
      defs,
    );
    const [leeId, ...allies] = [
      namedIn(game, "p1", "base", lee.id)[0]!,
      ...namedIn(game, "p1", "base", ally.id),
    ];
    const [buffedHere, plainHere, buffedBase, buffedElsewhere] = allies;
    placeAt(game, 0, "p1", [leeId, buffedHere!, plainHere!]);
    placeAt(game, 1, "p1", [buffedElsewhere!]);
    game.edit((draft) => {
      draft.cards[leeId!]!.counters = { buff: 1 };
      draft.cards[buffedHere!]!.counters = { buff: 1 };
      draft.cards[buffedBase!]!.counters = { buff: 1 };
      draft.cards[buffedElsewhere!]!.counters = { buff: 1 };
    });

    expect(mightOf(game, buffedHere!)).toBe(5);
    expect(mightOf(game, plainHere!)).toBe(2);
    expect(mightOf(game, buffedBase!)).toBe(3);
    expect(mightOf(game, buffedElsewhere!)).toBe(3);
    // Lee Sin gets his own Buff's +1, never his own "other units" bonus.
    expect(mightOf(game, leeId!)).toBe(7);

    game.edit((draft) => {
      moveCard(draft, leeId!, { zone: "base", seat: "p1" });
    });
    expect(mightOf(game, buffedHere!)).toBe(3);
  });
});
