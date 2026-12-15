import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { answer, defsOf, free, makeGame, namedIn, resolveAll, toTrash } from "../lot-319/helpers";

const reksai = free("Rek'Sai - Breacher");
const sergeant = free("Vanguard Sergeant");
const legion: CardDefinition = {
  id: "trash-test-unit",
  name: "Trash Test Unit",
  type: "unit",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  might: 3,
  tags: [],
};
const rune = free("Fury Rune");
const defs = defsOf(reksai, sergeant, legion, rune);

const undyingScript = {
  name: "Trash Test Unit",
  abilities: [
    {
      id: "fromTrash",
      kind: "passive",
      zone: "trash",
      effects: [
        {
          affects: "self",
          op: { kind: "permission", fromZone: "trash" },
          duration: "permanent",
        },
      ],
    },
  ],
};

function withRekSai() {
  return makeGame(
    {
      p1: {
        base: [reksai.id],
        hand: [sergeant.id, legion.id],
        runes: Array<string>(5).fill(rune.id),
      },
    },
    defs,
    [undyingScript],
  );
}

describe("Rek'Sai - Breacher: Friendly units played from anywhere other than a player's hand have [Accelerate].", () => {
  it("is registered with Accelerate, Assault and the non-hand passive", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Rek'Sai - Breacher")).toBe(true);
    expect(CARD_SCRIPTS["Rek'Sai - Breacher"]!.keywords).toEqual([
      { id: "accelerate" },
      { id: "assault" },
    ]);
    expect(CARD_SCRIPTS["Rek'Sai - Breacher"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: {
            type: "unit",
            controller: "friendly",
            zone: "chain",
            playedFromHand: false,
          },
          op: { kind: "grantKeyword", keyword: { id: "accelerate" } },
        },
      ],
    });
  });

  it("does not grant Accelerate to a unit played from the hand", () => {
    const game = withRekSai();
    game.play(sergeant.id);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    const [played] = namedIn(game, "p1", "base", sergeant.id);
    expect(game.state.cards[played!]!.exhausted).toBe(true);
  });

  it("grants Accelerate to a friendly unit played from the Trash, which can be paid", () => {
    const game = withRekSai();
    const [inHand] = namedIn(game, "p1", "hand", legion.id);
    const inTrash = toTrash(game, inHand!, "p1");
    game.apply({ type: "playCard", seat: "p1", cardId: inTrash });
    expect(game.state.pendingDecision).toMatchObject({
      kind: "yesNo",
      seat: "p1",
      params: { keyword: "accelerate" },
    });
    answer(game, true);
    resolveAll(game);
    const [played] = namedIn(game, "p1", "base", legion.id);
    expect(played).toBeDefined();
    expect(game.state.cards[played!]!.exhausted).toBe(false);
  });

  it("declining Accelerate leaves the unit exhausted", () => {
    const game = withRekSai();
    const [inHand] = namedIn(game, "p1", "hand", legion.id);
    const inTrash = toTrash(game, inHand!, "p1");
    game.apply({ type: "playCard", seat: "p1", cardId: inTrash });
    answer(game, false);
    resolveAll(game);
    const [played] = namedIn(game, "p1", "base", legion.id);
    expect(game.state.cards[played!]!.exhausted).toBe(true);
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = withRekSai();
      const [inHand] = namedIn(game, "p1", "hand", legion.id);
      const inTrash = toTrash(game, inHand!, "p1");
      game.apply({ type: "playCard", seat: "p1", cardId: inTrash });
      answer(game, true);
      resolveAll(game);
      return JSON.stringify(game.state);
    };
    expect(run()).toBe(run());
  });
});
