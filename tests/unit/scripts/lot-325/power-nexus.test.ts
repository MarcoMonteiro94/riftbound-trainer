import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { becomeField, def, defsOf, free, makeGame, namedIn, placeAt, settle } from "./helpers";

const nexus = free("Power Nexus");
const unit = free("Vanguard Sergeant");
const gust = free("Gust");
const rune = def("Fury Rune");
const defs = defsOf(nexus, unit, gust, rune);

function hold(pay: boolean, runes: number) {
  const game = makeGame(
    {
      p1: {
        base: [unit.id],
        runes: Array<string>(runes).fill(rune.id),
        mainDeck: Array<string>(6).fill(gust.id),
      },
      p2: { mainDeck: Array<string>(6).fill(gust.id) },
    },
    defs,
  );
  becomeField(game, 0, "Power Nexus", "p1");
  const [mine] = namedIn(game, "p1", "base", unit.id);
  placeAt(game, 0, "p1", [mine!]);
  game.apply({ type: "endTurn", seat: "p1" });
  settle(game);
  game.apply({ type: "endTurn", seat: "p2" });
  settle(game);
  let before = game.state.players.p1.points;
  let answered: boolean | undefined;
  for (let guard = 0; guard < 40; guard++) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "yesNo") {
        before = game.state.players.p1.points;
        const options = (decision as { options?: readonly boolean[] }).options ?? [true, false];
        const answer = options.includes(pay) ? pay : false;
        answered = answer;
        if (answer) {
          const runeIds = namedIn(game, "p1", "base", rune.id);
          game.decide(true, {
            payWith: runeIds.map((runeId) => ({ runeId, ability: "recycle" as const })),
          });
        } else {
          game.decide(false);
        }
      } else throw new Error(`Unexpected decision ${decision.kind}`);
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    break;
  }
  return { game, before, answered };
}

describe("Power Nexus: When you hold here, you may pay [A][A][A][A] to score 1 point.", () => {
  it("is registered with the optional four universal Power cost and gainPoint", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Power Nexus")).toBe(true);
    expect(CARD_SCRIPTS["Power Nexus"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "hold", player: "you", here: true },
      optional: true,
      cost: { power: ["A", "A", "A", "A"] },
      effect: { kind: "gainPoint", amount: 1 },
    });
  });

  it("pays four Power by recycling four runes to score 1 point", () => {
    const { game, before, answered } = hold(true, 4);
    expect(answered).toBe(true);
    expect(game.state.players.p1.points).toBe(before + 1);
    expect(
      namedIn(game, "p1", "base", rune.id).length + game.state.players.p1.runeDeck.length,
    ).toBe(4);
  });

  it("declining or lacking the Power scores no extra point", () => {
    const declined = hold(false, 4);
    expect(declined.answered).toBe(false);
    expect(declined.game.state.players.p1.points).toBe(declined.before);
    expect(namedIn(declined.game, "p1", "base", rune.id)).toHaveLength(4);

    const broke = hold(true, 3);
    expect(broke.answered).toBe(false);
    expect(broke.game.state.players.p1.points).toBe(broke.before);
  });

  it("does not trigger when the opponent holds", () => {
    const game = makeGame(
      { p1: { base: [unit.id] }, p2: { mainDeck: Array<string>(6).fill(gust.id) } },
      defs,
    );
    becomeField(game, 0, "Power Nexus", "p2");
    const [mine] = namedIn(game, "p1", "base", unit.id);
    placeAt(game, 0, "p2", [mine!]);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
  });
});
