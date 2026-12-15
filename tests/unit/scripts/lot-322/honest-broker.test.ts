import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const broker = free("Honest Broker");
const vengeance = free("Vengeance");
const gust = free("Gust");
const defs = defsOf(broker, vengeance, gust);

describe("Honest Broker: [Deathknell] — Play a Gold gear token exhausted.", () => {
  it("is registered with the Deathknell trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Honest Broker")).toBe(true);
    expect(CARD_SCRIPTS["Honest Broker"]!.keywords?.[0]).toMatchObject({
      id: "deathknell",
      ability: {
        kind: "triggered",
        trigger: { event: "unitKilled", filter: { self: true } },
        effect: { kind: "playToken", token: "Gold", count: 1, location: "base", exhausted: true },
      },
    });
  });

  it("plays a Gold gear token exhausted when it dies", () => {
    const game = makeGame(
      {
        p1: { base: [broker.id], hand: [vengeance.id] },
      },
      defs,
    );
    game.play(vengeance.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", broker.id)).toHaveLength(1);
    const gold = namedIn(game, "p1", "base", "token:Gold");
    expect(gold).toHaveLength(1);
    expect(game.state.cards[gold[0]!]).toMatchObject({ token: true, exhausted: true });
    expect(game.defs[game.state.cards[gold[0]!]!.defId]).toMatchObject({
      name: "Gold",
      type: "gear",
    });
  });
});
