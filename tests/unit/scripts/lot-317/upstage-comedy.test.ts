import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  defsOf,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  rune,
  type Game,
} from "./helpers";

const comedy = free("Upstage Comedy");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(comedy, sergeant, rune);

const fastPay = (game: Game) =>
  game.state.players.p1.base
    .filter((id) => game.state.cards[id]!.defId === rune.id && !game.state.cards[id]!.exhausted)
    .slice(0, 2)
    .map((runeId) => ({ runeId, ability: "exhaust" as const }));

function staged() {
  const game = makeGame(
    {
      p1: {
        hand: [comedy.id],
        base: [sergeant.id, sergeant.id],
        runes: Array<string>(4).fill(rune.id),
      },
    },
    defs,
  );
  const units = namedIn(game, "p1", "base", sergeant.id);
  game.edit((draft) => {
    for (const id of units) draft.cards[id]!.exhausted = true;
  });
  return { game, units };
}

describe("Upstage Comedy: [Repeat] 2. Ready a unit.", () => {
  it("is registered with Repeat 2 and the ready effect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Upstage Comedy")).toBe(true);
    expect(CARD_SCRIPTS["Upstage Comedy"]!.keywords).toEqual([
      { id: "repeat", value: { energy: 2 } },
    ]);
    expect(CARD_SCRIPTS["Upstage Comedy"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [expect.objectContaining({ kind: "choose" }), { kind: "ready" }],
    });
  });

  it("unpaid, readies one unit; paid, readies a second chosen unit", () => {
    const unpaid = staged();
    unpaid.game.play(comedy.id);
    expect(unpaid.game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    unpaid.game.decide([unpaid.units[0]!]);
    if (unpaid.game.state.pendingDecision?.kind === "yesNo") answer(unpaid.game, false);
    resolveAll(unpaid.game);
    expect(unpaid.game.state.cards[unpaid.units[0]!]!.exhausted).toBe(false);
    expect(unpaid.game.state.cards[unpaid.units[1]!]!.exhausted).toBe(true);

    const paid = staged();
    paid.game.play(comedy.id, { payWith: fastPay(paid.game) });
    if (paid.game.state.pendingDecision?.kind === "chooseObjects")
      paid.game.decide([paid.units[0]!]);
    expect(paid.game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    answer(paid.game, true);
    paid.game.passBoth();
    if (paid.game.state.pendingDecision?.kind === "chooseObjects")
      paid.game.decide([paid.units[1]!]);
    resolveAll(paid.game);
    expect(paid.game.state.cards[paid.units[0]!]!.exhausted).toBe(false);
    expect(paid.game.state.cards[paid.units[1]!]!.exhausted).toBe(false);
  });

  it("rejects a play with no unit on the board", () => {
    const game = makeGame({ p1: { hand: [comedy.id] } }, defs);
    expect(rejectionOf(() => game.play(comedy.id)).code).toBe("no_legal_targets");
  });
});
