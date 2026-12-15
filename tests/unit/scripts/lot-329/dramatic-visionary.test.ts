import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, free, makeGame, namedIn, resolveAll } from "./helpers";

const visionary = free("Dramatic Visionary");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const gust = free("Gust");
const vengeance = free("Vengeance");
const defs = defsOf(visionary, sergeant, poro, gust, vengeance);

function killed() {
  const game = makeGame(
    {
      p1: {
        base: [visionary.id],
        hand: [vengeance.id],
        mainDeck: [sergeant.id, poro.id, gust.id, gust.id],
      },
    },
    defs,
  );
  const [rex] = namedIn(game, "p1", "base", visionary.id);
  const [top, second] = game.state.players.p1.mainDeck;
  game.play(vengeance.id);
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") {
      const options = decision.options as readonly string[];
      if (options.includes(rex!)) return [rex!];
      if (options.includes(second!)) return [second!];
    }
    if (decision.kind === "orderItems") return decision.options as string[];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return { game, top: top!, second: second! };
}

describe("Dramatic Visionary: [Deathknell] [Predict 2].", () => {
  it("is registered with the Deathknell Predict 2", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Dramatic Visionary")).toBe(true);
    expect(CARD_SCRIPTS["Dramatic Visionary"]!.keywords).toMatchObject([
      {
        id: "deathknell",
        ability: {
          kind: "triggered",
          trigger: { event: "unitKilled", filter: { self: true } },
          effect: { kind: "predict", amount: 2 },
        },
      },
    ]);
  });

  it("predicts 2 when it dies: recycles the chosen card and keeps the other on top", () => {
    const { game, top, second } = killed();
    expect(namedIn(game, "p1", "trash", visionary.id)).toHaveLength(1);
    expect(game.state.players.p1.mainDeck[0]).toBe(top);
    expect(game.state.cards[second]).toBeUndefined();
    const deck = game.state.players.p1.mainDeck;
    expect(game.state.cards[deck.at(-1)!]!.defId).toBe(poro.id);
  });

  it("lets the player order both kept cards on top", () => {
    const game = makeGame(
      {
        p1: {
          base: [visionary.id],
          hand: [vengeance.id],
          mainDeck: [sergeant.id, poro.id, gust.id, gust.id],
        },
      },
      defs,
    );
    const [rex] = namedIn(game, "p1", "base", visionary.id);
    const [top, second] = game.state.players.p1.mainDeck;
    game.play(vengeance.id);
    let predict = false;
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        const options = decision.options as readonly string[];
        if (options.includes(rex!)) return [rex!];
        if (options.includes(top!) && options.includes(second!)) {
          predict = true;
          return [];
        }
      }
      if (decision.kind === "orderItems") return [second!, top!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(predict).toBe(true);
    expect(game.state.players.p1.mainDeck.slice(0, 2)).toEqual([second, top]);
  });

  it("does nothing when the deck is empty", () => {
    const game = makeGame(
      { p1: { base: [visionary.id], hand: [vengeance.id] } },
      defsOf(visionary, vengeance),
    );
    game.play(vengeance.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", visionary.id)).toHaveLength(1);
  });
});
