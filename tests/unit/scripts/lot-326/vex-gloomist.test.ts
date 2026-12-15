import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, drive, free, makeGame, namedIn, placeAt } from "./helpers";

const vex = free("Vex - Gloomist");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(vex, sergeant, gust);

function staged(answer: boolean | null) {
  const game = makeGame(
    {
      p1: {
        legend: vex.id,
        base: [sergeant.id],
        mainDeck: [gust.id, gust.id, gust.id],
      },
      p2: { mainDeck: [gust.id, gust.id, gust.id] },
    },
    defs,
  );
  const [unit] = namedIn(game, "p1", "base", sergeant.id);
  placeAt(game, 0, "p1", [unit!]);
  const legend = namedIn(game, "p1", "legendZone", vex.id)[0]!;
  const respond = (decision: { kind: string }) => {
    if (decision.kind === "yesNo" && answer !== null) return answer;
    return [];
  };
  game.apply({ type: "endTurn", seat: "p1" });
  drive(game, respond);
  game.apply({ type: "endTurn", seat: "p2" });
  drive(game, respond);
  return { game, legend };
}

describe("Vex - Gloomist: When you or an ally hold, you may exhaust me to draw 1.", () => {
  it("is registered with the optional hold trigger and exhaust cost", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Vex - Gloomist")).toBe(true);
    expect(CARD_SCRIPTS["Vex - Gloomist"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      optional: true,
      cost: { exhaustSelf: true },
      trigger: { event: "scored", method: "hold", player: "you" },
      effect: { kind: "draw", amount: 1 },
    });
  });

  it("exhausts itself and draws 1 when its controller holds and accepts", () => {
    const accepted = staged(true);
    const declined = staged(false);
    expect(accepted.game.state.cards[accepted.legend]!.exhausted).toBe(true);
    expect(declined.game.state.cards[declined.legend]!.exhausted).toBe(false);
    // Both runs draw in the next Draw Phase; accepting draws exactly one more.
    expect(namedIn(accepted.game, "p1", "hand", gust.id)).toHaveLength(
      namedIn(declined.game, "p1", "hand", gust.id).length + 1,
    );
  });
});
