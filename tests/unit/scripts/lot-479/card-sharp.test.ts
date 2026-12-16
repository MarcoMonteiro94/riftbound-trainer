import { describe, expect, it } from "vitest";
import type { Seat } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, driveWith, free, makeGame, namedIn } from "./helpers";

const sharp = free("Card Sharp");
const defs = defsOf(sharp);

function playSharp(answers: Partial<Record<Seat, boolean>>) {
  const game = makeGame({ p1: { hand: [sharp.id] } }, defs);
  const asked: Seat[] = [];
  game.play(sharp.id);
  driveWith(game, (decision) => {
    if (decision.kind === "yesNo") {
      asked.push(decision.seat);
      return answers[decision.seat] ?? false;
    }
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return { game, asked };
}

describe("Card Sharp: when you play me, you and each opponent may play a Gold gear token exhausted; for each opponent who did, you play a Gold gear token exhausted.", () => {
  it("is registered with the play trigger, the each-player choice and the per-opponent repeat", () => {
    expect(CARD_SCRIPTS["Card Sharp"]!.abilities).toMatchObject([
      {
        kind: "triggered",
        trigger: { event: "cardPlayed", filter: { self: true } },
        effect: {
          kind: "sequence",
          steps: [
            { kind: "eachPlayer", bind: "playedGold", step: { kind: "may" } },
            { kind: "repeat", times: { countOfSeats: { bound: "playedGold" }, whose: "opponent" } },
          ],
        },
      },
    ]);
  });

  it("plays one Gold for each player who chose to, plus one for you per opponent who did", () => {
    const { game, asked } = playSharp({ p1: true, p2: true });
    expect(asked).toEqual(["p1", "p2"]);
    const mine = namedIn(game, "p1", "base", "token:Gold");
    const theirs = namedIn(game, "p2", "base", "token:Gold");
    expect(mine).toHaveLength(2);
    expect(theirs).toHaveLength(1);
    for (const id of [...mine, ...theirs]) {
      expect(game.state.cards[id]).toMatchObject({ token: true, exhausted: true });
    }
  });

  it("does not count your own choice: only an opponent who did gives you an extra Gold", () => {
    const onlyMe = playSharp({ p1: true, p2: false });
    expect(namedIn(onlyMe.game, "p1", "base", "token:Gold")).toHaveLength(1);
    expect(namedIn(onlyMe.game, "p2", "base", "token:Gold")).toHaveLength(0);

    const onlyThem = playSharp({ p1: false, p2: true });
    expect(namedIn(onlyThem.game, "p1", "base", "token:Gold")).toHaveLength(1);
    expect(namedIn(onlyThem.game, "p2", "base", "token:Gold")).toHaveLength(1);
  });

  it("plays no Gold when both decline", () => {
    const { game } = playSharp({ p1: false, p2: false });
    expect(namedIn(game, "p1", "base", "token:Gold")).toHaveLength(0);
    expect(namedIn(game, "p2", "base", "token:Gold")).toHaveLength(0);
  });
});
