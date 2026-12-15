import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, settle, type Game } from "../lot-317/helpers";

const card = free("Jae Medarda");
const cleave = free("Cleave");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");

const tapper: CardDefinition = {
  id: "tapper-test",
  name: "Tapper Test",
  type: "unit",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: [],
};
const tapperScript = {
  name: "Tapper Test",
  abilities: [
    {
      id: "tap",
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
          { kind: "giveMight", target: { bound: "unit" }, amount: 1, duration: "thisTurn" },
        ],
      },
    },
  ],
};
const defs = defsOf(card, cleave, sergeant, gust, tapper);

function castAt(game: Game, defId: string, target: string, seat: "p1" | "p2" = "p1") {
  game.play(defId, { seat });
  const decision = game.state.pendingDecision;
  if (decision?.kind === "chooseObjects") game.decide([target]);
  resolveAll(game);
}

describe("Jae Medarda: When you choose me with a spell, draw 1.", () => {
  it("is registered with the targeted spell trigger on itself", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Jae Medarda")).toBe(true);
    expect(CARD_SCRIPTS["Jae Medarda"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "targeted",
        sourceType: "spell",
        player: "you",
        filter: { self: true },
      },
      effect: { kind: "draw", amount: 1 },
    });
  });

  it("draws 1 when its controller chooses it with a spell", () => {
    const game = makeGame(
      {
        p1: { hand: [cleave.id], base: [card.id], mainDeck: [gust.id, gust.id] },
      },
      defs,
    );
    const [jae] = namedIn(game, "p1", "base", card.id);
    castAt(game, cleave.id, jae!);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("does not trigger for an opponent's spell or a spell choosing another unit", () => {
    const theirs = makeGame(
      {
        p1: { base: [card.id], mainDeck: [gust.id, gust.id] },
        p2: { hand: [cleave.id] },
      },
      defs,
    );
    const [jae] = namedIn(theirs, "p1", "base", card.id);
    theirs.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    castAt(theirs, cleave.id, jae!, "p2");
    expect(namedIn(theirs, "p1", "hand", gust.id)).toHaveLength(0);

    const other = makeGame(
      {
        p1: {
          hand: [cleave.id],
          base: [card.id, sergeant.id],
          mainDeck: [gust.id, gust.id],
        },
      },
      defs,
    );
    const [unit] = namedIn(other, "p1", "base", sergeant.id);
    castAt(other, cleave.id, unit!);
    expect(namedIn(other, "p1", "hand", gust.id)).toHaveLength(0);
  });

  it("does not trigger for an ability that chooses Jae Medarda", () => {
    const game = makeGame(
      {
        p1: { base: [card.id, tapper.id], mainDeck: [gust.id, gust.id] },
      },
      defs,
      [tapperScript],
    );
    const [jae] = namedIn(game, "p1", "base", card.id);
    const [tap] = namedIn(game, "p1", "base", tapper.id);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: tap!,
      abilityId: "tap",
    });
    settle(game);
    if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([jae!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
  });
});
