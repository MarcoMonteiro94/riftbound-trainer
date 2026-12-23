import { describe, expect, it } from "vitest";
import { HIDDEN_DEF_ID, projectState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, driveWith, free, makeGame, namedIn, placeAt, rejectionOf } from "./helpers";

const rebuttal = free("Rebuttal");
const gust = def("Gust");
const upFromTheDeep = def("Up from the Deep");
const moonlight = def("Moonlight Affliction");
const poro = free("Daring Poro");
const defs = defsOf(rebuttal, gust, upFromTheDeep, moonlight, poro);

function battlefieldWithTwoPoros() {
  const game = makeGame(
    {
      p1: { hand: [rebuttal.id, upFromTheDeep.id], base: [poro.id], mainDeck: [] },
      p2: { hand: [gust.id], base: [poro.id], mainDeck: [] },
    },
    defs,
  );
  const [ally] = namedIn(game, "p1", "base", poro.id);
  const [enemy] = namedIn(game, "p2", "base", poro.id);
  placeAt(game, 0, "p1", [ally!]);
  placeAt(game, 0, "p1", [enemy!]);
  const [gustInHand] = namedIn(game, "p2", "hand", gust.id);
  const [openSpell] = namedIn(game, "p1", "hand", upFromTheDeep.id);
  game.edit((draft) => {
    draft.runePools.p1.energy = 10;
    draft.runePools.p1.power.mind = 2;
    draft.runePools.p1.universal = 1;
    draft.runePools.p2.energy = 5;
    draft.runePools.p2.power.chaos = 1;
  });
  return { game, ally: ally!, enemy: enemy!, gustInHand: gustInHand!, openSpell: openSpell! };
}

/** Opens a chain with p1's spell, has p2 answer with Gust, then lets p1 play Rebuttal. */
function toRebuttal() {
  const staged = battlefieldWithTwoPoros();
  const { game, ally, gustInHand, openSpell } = staged;
  game.apply({ type: "playCard", seat: "p1", cardId: openSpell });
  game.apply({ type: "passPriority", seat: "p1" });
  game.apply({ type: "playCard", seat: "p2", cardId: gustInHand });
  expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p2" });
  game.decide([ally]);
  const gustItem = game.state.chain.items.find(
    (item) => item.kind === "card" && game.state.cards[item.sourceId!]?.defId === gust.id,
  )!;
  const gustChainId = gustItem.sourceId!;
  game.apply({ type: "passPriority", seat: "p2" });
  game.play(rebuttal.id);
  return { ...staged, gustChainId };
}

describe("Rebuttal: [Reaction]. Choose a spell with Energy cost no more than 4. You may pay [A]. If you do, gain control of it and you may make new choices for it. Otherwise, counter it.", () => {
  it("is registered with the cost-4 spell choice, optional [A], gainControl and newChoices", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Rebuttal")).toBe(true);
    expect(CARD_SCRIPTS["Rebuttal"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "spell", cost: { op: "lte", value: 4 } }, bind: "spell" },
        {
          kind: "payToDo",
          cost: { power: ["A"] },
          step: { kind: "gainControl", target: { bound: "spell" } },
        },
        {
          kind: "ifYouDid",
          then: { kind: "newChoices", target: { bound: "spell" } },
          else: { kind: "counter", target: { bound: "spell" } },
        },
      ],
    });
  });

  it("when [A] is paid, steals the spell, lets p1 choose new targets and resolves it for p1", () => {
    const { game, ally, enemy, gustChainId } = toRebuttal();
    const stages: string[] = [];
    let picks = 0;
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        picks += 1;
        expect(decision.seat).toBe("p1");
        if (picks === 1) {
          expect(decision.options as string[]).toContain(gustChainId);
          return [gustChainId];
        }
        stages.push("newChoices");
        expect(decision.options as string[]).toEqual(expect.arrayContaining([ally, enemy]));
        return [enemy];
      }
      if (decision.kind === "yesNo") {
        expect(decision.seat).toBe("p1");
        return true;
      }
      // The stolen or surviving spell may ask where its tokens go (#1389).
      if (decision.kind === "chooseLocation") return "base";
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(stages).toEqual(["newChoices"]);
    // Gust was re-targeted by p1 to return p2's Poro; the original target stayed.
    expect(namedIn(game, "p2", "hand", poro.id)).toHaveLength(1);
    expect(game.state.players.p2.hand).not.toContain(enemy);
    expect(game.state.battlefields[0]!.units).toContain(ally);
    expect(game.state.battlefields[0]!.units).not.toContain(enemy);
    // Rebuttal's [A] was paid and both spells left the chain.
    expect(game.state.chain.items).toEqual([]);
  });

  it("when [A] is declined, counters the spell and leaves the original target alone", () => {
    const { game, ally, enemy, gustChainId } = toRebuttal();
    let picks = 0;
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        picks += 1;
        return [gustChainId];
      }
      if (decision.kind === "yesNo") return false;
      // The stolen or surviving spell may ask where its tokens go (#1389).
      if (decision.kind === "chooseLocation") return "base";
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(picks).toBe(1);
    expect(game.state.battlefields[0]!.units).toEqual(expect.arrayContaining([ally, enemy]));
    expect(namedIn(game, "p2", "trash", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", rebuttal.id)).toHaveLength(1);
  });

  it("counters the spell automatically when its controller cannot pay [A]", () => {
    const { game, ally, enemy, gustChainId } = toRebuttal();
    game.edit((draft) => {
      draft.runePools.p1.energy = 0;
      draft.runePools.p1.universal = 0;
      draft.runePools.p1.power.mind = 0;
      draft.runePools.p1.power.chaos = 0;
    });
    let picks = 0;
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        picks += 1;
        return [gustChainId];
      }
      if (decision.kind === "yesNo") throw new Error("no [A] to pay: no yes/no should be asked");
      // The stolen or surviving spell may ask where its tokens go (#1389).
      if (decision.kind === "chooseLocation") return "base";
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(picks).toBe(1);
    expect(game.state.battlefields[0]!.units).toEqual(expect.arrayContaining([ally, enemy]));
  });

  it("rejects the play when no spell on the chain costs 4 or less", () => {
    const game = makeGame(
      {
        p1: { hand: [rebuttal.id, moonlight.id], base: [poro.id], mainDeck: [] },
        p2: { hand: [moonlight.id], base: [poro.id], mainDeck: [] },
      },
      defs,
    );
    const [ally] = namedIn(game, "p1", "base", poro.id);
    const [moonlight1] = namedIn(game, "p1", "hand", moonlight.id);
    const [moonlight2] = namedIn(game, "p2", "hand", moonlight.id);
    game.edit((draft) => {
      draft.runePools.p1.energy = 20;
      draft.runePools.p1.power.mind = 2;
      draft.runePools.p2.energy = 20;
    });
    game.apply({ type: "playCard", seat: "p1", cardId: moonlight1! });
    game.decide([ally]);
    game.apply({ type: "passPriority", seat: "p1" });
    game.apply({ type: "playCard", seat: "p2", cardId: moonlight2! });
    game.decide([ally]);
    game.apply({ type: "passPriority", seat: "p2" });
    expect(rejectionOf(() => game.play(rebuttal.id)).code).toBe("no_legal_targets");
  });

  it("hides the Rebuttal player's hand in the opponent view", () => {
    const game = makeGame(
      { p1: { hand: [rebuttal.id], mainDeck: [] }, p2: { mainDeck: [] } },
      defs,
    );
    const view = projectState(game.state, "p2");
    for (const handle of view.players.p1.hand) {
      expect(view.cards[handle]).toMatchObject({ defId: HIDDEN_DEF_ID });
    }
    expect(view.cards[game.state.players.p1.hand[0]!]).toBeUndefined();
  });
});
