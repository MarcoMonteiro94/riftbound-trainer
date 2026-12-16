import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  setPool,
  toTrash,
} from "./helpers";

const warfare = free("Guerilla Warfare");
const teemo = free("Teemo - Scout");
const poro = free("Daring Poro");
const defs = defsOf(warfare, teemo, poro);

function stage() {
  const game = makeGame(
    {
      p1: { hand: [warfare.id, teemo.id, teemo.id, teemo.id, poro.id] },
      p2: { hand: [teemo.id] },
    },
    defs,
  );
  const p1Teemos = namedIn(game, "p1", "hand", teemo.id);
  const p1Poro = namedIn(game, "p1", "hand", poro.id)[0]!;
  const p2Teemo = namedIn(game, "p2", "hand", teemo.id)[0]!;
  const trashed = [p1Teemos[0]!, p1Teemos[1]!].map((id) => toTrash(game, id, "p1"));
  toTrash(game, p1Poro, "p1");
  const enemyTrashed = toTrash(game, p2Teemo, "p2");
  return { game, trashed, p1TeemoInHand: p1Teemos[2]!, enemyTrashed };
}

describe("Guerilla Warfare: return up to two Hidden cards from your trash; hide ignoring costs this turn.", () => {
  it("offers only Hidden cards in your own trash and returns up to two to hand", () => {
    const { game, trashed, enemyTrashed } = stage();
    expect(CARD_SCRIPTS["Guerilla Warfare"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { zone: "trash", controller: "friendly", keyword: "hidden" },
          count: { upTo: 2 },
          bind: "cards",
        },
        { kind: "returnToHand", target: { bound: "cards" } },
        { kind: "createDelayed" },
      ],
    });
    game.play(warfare.id);
    let offered: readonly string[] = [];
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        offered = decision.options as readonly string[];
        return [...trashed];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect([...offered].sort()).toEqual([...trashed].sort());
    expect(offered).not.toContain(enemyTrashed);
    expect(
      game.state.players.p1.hand.filter((id) => game.state.cards[id]?.defId === teemo.id),
    ).toHaveLength(3); // one was already in hand; two returned
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", teemo.id)).toHaveLength(1);
  });

  it("lets you hide cards ignoring costs this turn", () => {
    const { game, trashed } = stage();
    game.play(warfare.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [...trashed];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    const hiddenId = namedIn(game, "p1", "hand", teemo.id)[0]!;
    const field = game.state.battlefields[0]!.card;
    game.edit((draft) => {
      draft.battlefields[0]!.units = [];
      draft.battlefields[0]!.controller = "p1";
      draft.cards[field]!.controller = "p1";
    });
    game.apply({ type: "hide", seat: "p1", cardId: hiddenId, battlefieldId: field });
    expect(namedIn(game, "p1", "hand", teemo.id).length).toBeLessThan(3);
    expect(game.state.runePools.p1).toMatchObject({ energy: 0, universal: 0 });
  });

  it("still marks the ignoring-costs effect when you return no card", () => {
    const { game } = stage();
    game.play(warfare.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    const field = game.state.battlefields[0]!.card;
    game.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
      draft.cards[field]!.controller = "p1";
    });
    const hiddenId = namedIn(game, "p1", "hand", teemo.id)[0]!;
    game.apply({ type: "hide", seat: "p1", cardId: hiddenId, battlefieldId: field });
    expect(game.state.battlefields[0]!.facedown).not.toBeNull();
  });

  it("expires at the end of the turn", () => {
    const { game, trashed } = stage();
    game.play(warfare.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [...trashed];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    setPool(game, 0);
    expect(game.state.delayed.length).toBeGreaterThan(0);
    game.apply({ type: "endTurn", seat: "p1" });
    game.apply({ type: "endTurn", seat: "p2" });
    const field = game.state.battlefields[0]!.card;
    game.edit((draft) => {
      draft.battlefields[0]!.controller = "p1";
      draft.cards[field]!.controller = "p1";
    });
    const hiddenId = namedIn(game, "p1", "hand", teemo.id)[0]!;
    expect(
      rejectionOf(() =>
        game.apply({ type: "hide", seat: "p1", cardId: hiddenId, battlefieldId: field }),
      ).code,
    ).toBe("cannot_pay_cost");
  });
});
