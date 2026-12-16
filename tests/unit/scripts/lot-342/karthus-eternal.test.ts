import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, free, makeGame, namedIn, type Game } from "./helpers";

const karthus = free("Karthus - Eternal");
const broker = free("Honest Broker");
const vengeance = free("Vengeance");
const poro = free("Daring Poro");
const defs = defsOf(karthus, broker, vengeance, poro);

function killBroker(options: { karthusSeat?: "p1" | "p2" } = {}): Game {
  const { karthusSeat } = options;
  const game = makeGame(
    {
      p1: {
        base: karthusSeat === "p1" ? [karthus.id, broker.id] : [broker.id],
        hand: [vengeance.id],
        mainDeck: Array<string>(4).fill(poro.id),
      },
      p2: {
        base: karthusSeat === "p2" ? [karthus.id] : [],
        mainDeck: Array<string>(4).fill(poro.id),
      },
    },
    defs,
  );
  const [target] = namedIn(game, "p1", "base", broker.id);
  game.play(vengeance.id);
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") return [target!];
    if (decision.kind === "orderItems") return [...(decision.options as readonly string[])];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return game;
}

describe("Karthus - Eternal: Your [Deathknell] effects trigger an additional time.", () => {
  it("is registered with the passive additional Deathknell trigger for you", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Karthus - Eternal")).toBe(true);
    expect(CARD_SCRIPTS["Karthus - Eternal"]!.abilities).toMatchObject([
      {
        kind: "passive",
        effects: [
          {
            affects: { player: "you" },
            op: { kind: "additionalTrigger", keyword: "deathknell" },
          },
        ],
      },
    ]);
  });

  it("triggers your unit's Deathknell twice while Karthus is on your board", () => {
    const game = killBroker({ karthusSeat: "p1" });
    expect(namedIn(game, "p1", "trash", broker.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", "token:Gold")).toHaveLength(2);
  });

  it("does not add a trigger without Karthus or when Karthus is the opponent's", () => {
    expect(namedIn(killBroker(), "p1", "base", "token:Gold")).toHaveLength(1);
    expect(namedIn(killBroker({ karthusSeat: "p2" }), "p1", "base", "token:Gold")).toHaveLength(1);
  });
});
